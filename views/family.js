/* Family & Home: people (birthday, anniversary, keep-in-touch rhythm, gift ideas, requests)
   and other important dates. Dates create a reminder task 7 days ahead, once per year. */
import { esc, icon, today, addDays, daysBetween, dayLabel, uid, MON, $, $$ } from '../js/util.js';
import { all, get, put, patch, db } from '../js/db.js';
import { openSheet, closeSheet, toast, confirmBox } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { addTask, upsertTaskFromSource } from '../js/tasks.js';
import { registerSource } from '../js/search.js';
import { taskRow, bindTaskActions } from './taskui.js';

const EVERY = [[0, 'No reminder'], [3, 'Every 3 days'], [7, 'Weekly'], [14, 'Every 2 weeks'], [30, 'Monthly']];
const GIFT = { idea: 'Idea', bought: 'Bought', given: 'Given' };

/* next yearly occurrence of a YYYY-MM-DD (or MM-DD) on/after today */
export function nextOccur(date) {
  if (!date) return '';
  const md = date.length > 5 ? date.slice(5) : date, y = +today().slice(0, 4);
  const fix = yy => (md === '02-29' && !(yy % 4 === 0 && (yy % 100 !== 0 || yy % 400 === 0))) ? yy + '-02-28' : yy + '-' + md;
  let d = fix(y); if (d < today()) d = fix(y + 1); return d;
}
const yearsAt = (date, on) => date && date.length > 5 && +date.slice(0, 4) > 1900 ? +on.slice(0, 4) - +date.slice(0, 4) : 0;

/* every dated event: from people (birthday, anniversary) and the dates table */
export async function upcomingDates(days) {
  const out = [];
  (await all('people')).forEach(p => {
    if (p.birthday) out.push({ key: p.id + ':bd', label: p.name + '’s birthday', kind: 'birthday', date: p.birthday, href: '#/family/' + p.id });
    if (p.anniv) out.push({ key: p.id + ':an', label: p.name + ' · anniversary', kind: 'anniversary', date: p.anniv, href: '#/family/' + p.id });
  });
  (await all('dates')).forEach(d => out.push({ key: d.id, label: d.label, kind: d.kind || 'other', date: d.date, yearly: d.yearly !== false, href: '#/family/dates' }));
  return out.map(e => Object.assign(e, { next: e.yearly === false ? e.date : nextOccur(e.date) }))
    .filter(e => e.next && e.next >= today() && daysBetween(today(), e.next) <= days)
    .map(e => Object.assign(e, { in: daysBetween(today(), e.next), age: yearsAt(e.date, e.next) }))
    .sort((a, b) => a.next < b.next ? -1 : 1);
}
export async function syncDateTasks() {
  for (const e of await upcomingDates(7)) {
    await upsertTaskFromSource('date', e.key + ':' + e.next, { title: e.label + (e.age ? ' (' + e.age + ')' : ''), due: e.next, cat: 'Personal', tags: ['family'] }, { update: false });
  }
}
/* people you meant to contact and haven't */
export async function dueContacts() {
  return (await all('people')).filter(p => p.every > 0).map(p => Object.assign({}, p, { over: daysBetween(addDays(p.last || '2000-01-01', p.every), today()) }))
    .filter(p => p.over >= 0).sort((a, b) => b.over - a.over);
}
export const markContacted = id => patch('people', id, { last: today() });

const when = e => e.in === 0 ? 'Today' : e.in === 1 ? 'Tomorrow' : 'in ' + e.in + 'd';
const dm = s => { if (!s) return ''; const m = +s.slice(5, 7), d = +s.slice(8, 10); return d + ' ' + MON[m - 1] + (+s.slice(0, 4) > 1900 ? ' ' + s.slice(0, 4) : ''); };

export async function renderFamily(root, sub) {
  if (sub === 'dates') return renderDates(root);
  if (sub) return renderPerson(root, sub);
  const people = (await all('people')).sort((a, b) => a.name.localeCompare(b.name));
  const up = await upcomingDates(45), due = await dueContacts();
  let h = '<header class="top"><a class="disc" href="#/apps" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b class="title">Family</b></div><button class="disc" type="button" id="pNew" aria-label="Add person">' + icon('plus', 22) + '</button></header>';
  if (due.length) h += '<section class="card"><h2>Keep in touch</h2>' + due.map(p => '<div class="vrow"><span class="sicon">' + icon('phone', 20) + '</span><span class="vt"><b>' + esc(p.name) + '</b><small>' + (p.last ? 'Last contact ' + esc(dayLabel(p.last)) : 'No contact logged') + '</small></span><button class="btn sm primary" type="button" data-touch="' + p.id + '">Done</button></div>').join('') + '</section>';
  h += '<section class="card"><h2>Coming up · 45 days<a class="more" href="#/family/dates">All dates</a></h2>' + (up.length ? up.map(e => '<a class="vrow" href="' + e.href + '"><span class="sicon">' + icon(e.kind === 'birthday' ? 'cake' : e.kind === 'anniversary' ? 'heart' : 'cal', 20) + '</span><span class="vt"><b>' + esc(e.label) + '</b><small>' + esc(dayLabel(e.next)) + (e.age ? ' · turns ' + e.age : '') + '</small></span><span class="st ' + (e.in <= 7 ? 'st-expiring' : '') + '">' + when(e) + '</span></a>').join('') : '<p class="empty">No dates in the next 45 days.</p>') + '</section>';
  h += '<section class="card"><h2>People<span class="count">' + people.length + '</span></h2>' + (people.length ? people.map(p => '<a class="vrow" href="#/family/' + p.id + '"><span class="sicon">' + icon('people', 20) + '</span><span class="vt"><b>' + esc(p.name) + '</b><small>' + esc([p.rel, p.birthday ? 'Birthday ' + dm(p.birthday).split(' ').slice(0, 2).join(' ') : ''].filter(Boolean).join(' · ')) + '</small></span>' + icon('chev', 18) + '</a>').join('') : '<p class="empty">Add family and close friends: birthdays, how often to call, gift ideas.</p>') + '</section>';
  root.innerHTML = h;
  $('#pNew', root).onclick = () => personForm();
  root.onclick = async e => { const b = e.target.closest('[data-touch]'); if (b) { await markContacted(b.dataset.touch); toast('Logged'); bus.refresh(); } };
}

function personForm(p) {
  p = p || { name: '', rel: '', phone: '', birthday: '', anniv: '', every: 0, notes: '' };
  openSheet(p.id ? 'Edit ' + p.name : 'Add person', '<form id="pF" autocomplete="off"><label class="lbl" for="pN">Name</label><input class="field" id="pN" required value="' + esc(p.name) + '"' + (p.id ? '' : ' autofocus') + '>' +
    '<div class="grid2"><div><label class="lbl" for="pR">Relation</label><input class="field" id="pR" value="' + esc(p.rel) + '" placeholder="Mother, friend…"></div><div><label class="lbl" for="pP">Phone</label><input class="field" id="pP" type="tel" value="' + esc(p.phone) + '"></div></div>' +
    '<div class="grid2"><div><label class="lbl" for="pB">Birthday</label><input class="field" type="date" id="pB" value="' + esc(p.birthday) + '"></div><div><label class="lbl" for="pA">Anniversary</label><input class="field" type="date" id="pA" value="' + esc(p.anniv) + '"></div></div>' +
    '<label class="lbl" for="pE">Remind me to get in touch</label><select class="field" id="pE">' + EVERY.map(([v, l]) => '<option value="' + v + '"' + (+p.every === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select>' +
    '<label class="lbl" for="pNo">Notes</label><textarea class="field" id="pNo" rows="2" placeholder="Sizes, likes, things to remember">' + esc(p.notes) + '</textarea>' +
    '<div class="row2 stick"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>', sh => {
    sh.querySelector('[data-cancel]').onclick = closeSheet;
    $('#pF', sh).onsubmit = async e => {
      e.preventDefault();
      const v = { name: $('#pN', sh).value.trim(), rel: $('#pR', sh).value.trim(), phone: $('#pP', sh).value.trim(), birthday: $('#pB', sh).value, anniv: $('#pA', sh).value, every: +$('#pE', sh).value, notes: $('#pNo', sh).value.trim() };
      if (!v.name) return;
      if (!p.id && v.every) v.last = today();
      const s = await put('people', Object.assign({}, p, v));
      await syncDateTasks(); closeSheet();
      if (p.id) bus.refresh(); else location.hash = '#/family/' + s.id;
    };
  });
}

async function renderPerson(root, id) {
  const p = await get('people', id);
  if (!p) { root.innerHTML = '<header class="top"><a class="disc" href="#/family" aria-label="Back">' + icon('back', 22) + '</a></header><p class="empty">Not found.</p>'; return; }
  const reqs = (await db.tasks.where('src').equals('person').toArray()).filter(t => !t.del && String(t.srcId).indexOf(id + ':') === 0).sort((a, b) => (a.status === 'open') === (b.status === 'open') ? b.cr - a.cr : a.status === 'open' ? -1 : 1);
  const gifts = p.gifts || [];
  let h = '<header class="top"><a class="disc" href="#/family" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b>' + esc(p.name) + '</b></div><button class="disc" type="button" id="pEd" aria-label="Edit">' + icon('edit', 20) + '</button></header>';
  h += '<section class="card"><h2>About</h2>' +
    (p.rel ? '<div class="fld"><span class="fl">Relation</span><span class="fv">' + esc(p.rel) + '</span></div>' : '') +
    (p.phone ? '<div class="fld"><span class="fl">Phone</span><span class="fv">' + esc(p.phone) + '</span><a class="disc sm" href="tel:' + esc(p.phone.replace(/[^\d+]/g, '')) + '" aria-label="Call">' + icon('phone', 16) + '</a></div>' : '') +
    (p.birthday ? '<div class="fld"><span class="fl">Birthday</span><span class="fv">' + esc(dm(p.birthday)) + '</span></div>' : '') +
    (p.anniv ? '<div class="fld"><span class="fl">Anniversary</span><span class="fv">' + esc(dm(p.anniv)) + '</span></div>' : '') +
    (p.every ? '<div class="fld"><span class="fl">Contact</span><span class="fv">' + esc(EVERY.find(x => x[0] === +p.every)[1]) + ' · last ' + esc(p.last ? dayLabel(p.last) : 'never') + '</span><button class="btn sm primary" type="button" id="pTouch">Done</button></div>' : '') +
    (p.notes ? '<p class="ci-note">' + esc(p.notes) + '</p>' : '') + '</section>';
  h += '<section class="card"><h2>Requests<button class="more" type="button" id="rqAdd">+ Add</button></h2>' + (reqs.length ? reqs.map(taskRow).join('') : '<p class="empty">Things they asked for. Each one also shows in Tasks.</p>') + '</section>';
  h += '<section class="card"><h2>Gift ideas<button class="more" type="button" id="gAdd">+ Add</button></h2>' + (gifts.length ? gifts.map(g => '<div class="vrow"><span class="sicon">' + icon('gift', 20) + '</span><span class="vt"><b>' + esc(g.t) + '</b></span><button class="st st-' + (g.s === 'idea' ? 'valid' : g.s === 'bought' ? 'expiring' : 'none') + '" type="button" data-gift="' + g.id + '">' + GIFT[g.s] + '</button></div>').join('') + '<p class="hint">Tap the status to move it on: Idea → Bought → Given.</p>' : '<p class="empty">No ideas yet.</p>') + '</section>';
  h += '<button class="btn danger wide" type="button" id="pDel">' + icon('trash', 18) + 'Remove ' + esc(p.name) + '</button>';
  root.innerHTML = h;
  bindTaskActions(root);
  $('#pEd', root).onclick = () => personForm(p);
  const pt = $('#pTouch', root); if (pt) pt.onclick = async () => { await markContacted(id); toast('Logged'); bus.refresh(); };
  $('#rqAdd', root).onclick = () => openSheet('Request from ' + p.name, '<form id="rqF" autocomplete="off"><input class="field" id="rqT" autofocus placeholder="e.g. Send photos of the house"><div class="grid2"><div><label class="lbl" for="rqD">By</label><input class="field" type="date" id="rqD"></div><div></div></div><button class="btn primary wide" type="submit">Add</button></form>', sh => {
    $('#rqF', sh).onsubmit = async e => { e.preventDefault(); const t = $('#rqT', sh).value.trim(); if (!t) return; await addTask({ title: p.name + ': ' + t, due: $('#rqD', sh).value, cat: 'Home', tags: ['family'], src: 'person', srcId: id + ':' + uid() }); closeSheet(); bus.refresh(); };
  });
  $('#gAdd', root).onclick = () => openSheet('Gift idea for ' + p.name, '<form id="gF" autocomplete="off"><input class="field" id="gT" autofocus placeholder="e.g. Perfume, size M shirt"><button class="btn primary wide" type="submit">Add</button></form>', sh => {
    $('#gF', sh).onsubmit = async e => { e.preventDefault(); const t = $('#gT', sh).value.trim(); if (!t) return; await patch('people', id, { gifts: gifts.concat([{ id: uid(), t, s: 'idea' }]) }); closeSheet(); bus.refresh(); };
  });
  root.onclick = async e => {
    const g = e.target.closest('[data-gift]'); if (!g) return;
    const cur = ((await get('people', id)).gifts || []).map(x => x.id === g.dataset.gift ? Object.assign({}, x, { s: x.s === 'idea' ? 'bought' : x.s === 'bought' ? 'given' : 'idea' }) : x);
    await patch('people', id, { gifts: cur }); bus.refresh();
  };
  $('#pDel', root).onclick = async () => {
    if (!(await confirmBox('Remove ' + p.name + '?', 'Their dates, gift ideas and notes are removed. Requests stay in Tasks.', 'Remove', true))) return;
    await patch('people', id, { del: 1 }); location.hash = '#/family';
    toast('Removed', 'Undo', async () => { await patch('people', id, { del: 0 }); bus.refresh(); });
  };
}

async function renderDates(root) {
  const list = (await all('dates')).map(d => Object.assign(d, { next: d.yearly === false ? d.date : nextOccur(d.date) })).sort((a, b) => (a.next || '9') < (b.next || '9') ? -1 : 1);
  root.innerHTML = '<header class="top"><a class="disc" href="#/family" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b>Important dates</b></div><button class="disc" type="button" id="dNew" aria-label="Add date">' + icon('plus', 22) + '</button></header>' +
    '<p class="muted">Birthdays and anniversaries live on each person. Add anything else here: home bills, school dates, memorials.</p>' +
    '<section class="card">' + (list.length ? list.map(d => '<button class="pick row" type="button" data-d="' + d.id + '"><span class="sicon">' + icon('cal', 20) + '</span><span><b>' + esc(d.label) + '</b><small>' + esc(dm(d.date)) + (d.yearly === false ? '' : ' · every year') + (d.next && d.next >= today() ? ' · next ' + esc(dayLabel(d.next)) : '') + '</small></span></button>').join('') : '<p class="empty">No dates yet.</p>') + '</section>';
  const form = d => {
    d = d || { label: '', date: '', yearly: true };
    openSheet(d.id ? 'Edit date' : 'Add date', '<form id="ddF" autocomplete="off"><label class="lbl" for="ddL">What</label><input class="field" id="ddL" required value="' + esc(d.label) + '">' +
      '<label class="lbl" for="ddD">Date</label><input class="field" type="date" id="ddD" required value="' + esc(d.date) + '">' +
      '<button class="toggle" type="button" id="ddY" role="switch" aria-checked="' + (d.yearly !== false) + '"><span><b>Every year</b></span><i class="sw"></i></button>' +
      '<div class="row2 stick">' + (d.id ? '<button class="btn danger" type="button" id="ddDel">Delete</button>' : '<button class="btn" type="button" data-cancel>Cancel</button>') + '<button class="btn primary" type="submit">Save</button></div></form>', sh => {
      $('#ddY', sh).onclick = e => { const b = e.currentTarget; b.setAttribute('aria-checked', b.getAttribute('aria-checked') !== 'true'); };
      const c = sh.querySelector('[data-cancel]'); if (c) c.onclick = closeSheet;
      const x = $('#ddDel', sh); if (x) x.onclick = async () => { await patch('dates', d.id, { del: 1 }); closeSheet(); bus.refresh(); };
      $('#ddF', sh).onsubmit = async e => { e.preventDefault(); await put('dates', Object.assign({}, d, { label: $('#ddL', sh).value.trim(), date: $('#ddD', sh).value, yearly: $('#ddY', sh).getAttribute('aria-checked') === 'true', kind: 'other' })); await syncDateTasks(); closeSheet(); bus.refresh(); };
    });
  };
  $('#dNew', root).onclick = () => form();
  $$('[data-d]', root).forEach(b => b.onclick = () => form(list.find(x => x.id === b.dataset.d)));
}

registerSource({ table: 'people', label: 'Family', icon: 'people', title: r => r.name, sub: r => r.rel || 'Person', href: r => '#/family/' + r.id });
registerSource({ table: 'dates', label: 'Dates', icon: 'cal', title: r => r.label, sub: r => dm(r.date), href: () => '#/family/dates' });
