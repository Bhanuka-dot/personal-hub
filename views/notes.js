/* Notes & Growth: notes, ideas, lessons, decisions (with review date), quick-copy snippets,
   and quarterly goals (1 main + 2 supporting) whose next actions are tasks. */
import { esc, icon, today, dayLabel, uid, $, $$ } from '../js/util.js';
import { all, get, put, patch, db } from '../js/db.js';
import { openSheet, closeSheet, toast, confirmBox, copyText } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { addTask, upsertTaskFromSource } from '../js/tasks.js';
import { registerSource } from '../js/search.js';
import { taskRow, bindTaskActions } from './taskui.js';

export const NTYPES = { note: 'Note', idea: 'Idea', lesson: 'Lesson', decision: 'Decision', snippet: 'Snippet' };
const NICON = { note: 'note', idea: 'bulb', lesson: 'star', decision: 'target', snippet: 'copy' };
let filter = 'all';

const preview = n => String(n.type === 'decision' ? (n.reason || n.body || '') : (n.body || '')).replace(/\s+/g, ' ').slice(0, 90);

export async function renderNotes(root, sub) {
  if (sub) return renderNote(root, sub);
  const notes = (await all('notes')).filter(n => filter === 'all' || n.type === filter).sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0) || b.up - a.up);
  let h = '<header class="top"><a class="disc" href="#/more" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b class="title">Notes</b></div><button class="disc" type="button" id="nNew" aria-label="New note">' + icon('plus', 22) + '</button></header>';
  h += '<nav class="tabs-x" aria-label="Note types">' + [['all', 'All']].concat(Object.keys(NTYPES).map(k => [k, NTYPES[k] + 's'])).map(([k, l]) => '<a href="#" data-f="' + k + '"' + (k === filter ? ' aria-current="page"' : '') + '>' + l + '</a>').join('') + '</nav>';
  h += '<section class="card">' + (notes.length ? notes.map(n => '<div class="vrow"><span class="sicon">' + icon(NICON[n.type] || 'note', 20) + '</span><a class="vt" href="#/notes/' + n.id + '"><b>' + (n.pin ? '★ ' : '') + esc(n.title || NTYPES[n.type]) + '</b><small>' + esc(preview(n)) + '</small></a>' +
    (n.type === 'snippet' ? '<button class="disc sm" type="button" data-copy="' + n.id + '" aria-label="Copy ' + esc(n.title) + '">' + icon('copy', 16) + '</button>' : '') + '</div>').join('') : '<p class="empty">' + (filter === 'snippet' ? 'Snippets are text you paste often: addresses, bank details for transfers, standard replies.' : 'Nothing here yet.') + '</p>') + '</section>';
  h += '<a class="pick row card-link" href="#/goals"><span class="sicon">' + icon('target', 20) + '</span><span><b>Quarter goals</b><small>1 main + 2 supporting, with next actions</small></span>' + icon('chev', 18) + '</a>';
  root.innerHTML = h;
  $('#nNew', root).onclick = () => noteForm(null, filter === 'all' ? 'note' : filter);
  root.onclick = async e => {
    const f = e.target.closest('[data-f]'); if (f) { e.preventDefault(); filter = f.dataset.f; bus.refresh(); return; }
    const c = e.target.closest('[data-copy]'); if (c) { const n = await get('notes', c.dataset.copy); toast((await copyText(n.body || '')) ? 'Copied' : 'Copy failed'); }
  };
}

function noteForm(n, type) {
  n = n || { type: type || 'note', title: '', body: '', tags: [], pin: false };
  const field = (id, label, v, rows) => '<label class="lbl" for="' + id + '">' + label + '</label>' + (rows ? '<textarea class="field" id="' + id + '" rows="' + rows + '">' + esc(v || '') + '</textarea>' : '<input class="field" id="' + id + '" value="' + esc(v || '') + '">');
  openSheet(n.id ? 'Edit' : 'New', '<form id="nF" autocomplete="off"><div class="seg" id="nT" role="group" aria-label="Type">' + Object.keys(NTYPES).map(k => '<button type="button" data-v="' + k + '" aria-pressed="' + (n.type === k) + '">' + NTYPES[k] + '</button>').join('') + '</div>' +
    field('nTi', 'Title', n.title) + '<div id="nBody"></div>' + field('nTg', 'Tags', (n.tags || []).join(', ')) +
    '<button class="toggle" type="button" id="nPin" role="switch" aria-checked="' + !!n.pin + '"><span><b>Pin to top</b></span><i class="sw"></i></button>' +
    '<div class="row2 stick"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>', sh => {
    let type = n.type;
    const body = () => {
      const keep = id => { const el = $('#' + id, sh); return el ? el.value : null; };
      const b = keep('nB'), r = keep('nRe'), a = keep('nAl'), rv = keep('nRv'), o = keep('nOu');
      $('#nBody', sh).innerHTML = type === 'decision'
        ? field('nB', 'Decision', b != null ? b : n.body, 2) + field('nRe', 'Why', r != null ? r : n.reason, 3) + field('nAl', 'Alternatives considered', a != null ? a : n.alts, 2) +
          '<div class="grid2"><div><label class="lbl" for="nRv">Review on</label><input class="field" type="date" id="nRv" value="' + esc(rv != null ? rv : (n.review || '')) + '"></div><div></div></div>' + field('nOu', 'Outcome / lesson', o != null ? o : n.outcome, 2)
        : field('nB', type === 'snippet' ? 'Text to copy' : 'Text', b != null ? b : n.body, 6);
    };
    body();
    $$('#nT button', sh).forEach(x => x.onclick = () => { type = x.dataset.v; $$('#nT button', sh).forEach(y => y.setAttribute('aria-pressed', y === x)); body(); });
    $('#nPin', sh).onclick = e => { const b = e.currentTarget; b.setAttribute('aria-checked', b.getAttribute('aria-checked') !== 'true'); };
    sh.querySelector('[data-cancel]').onclick = closeSheet;
    $('#nF', sh).onsubmit = async e => {
      e.preventDefault();
      const val = id => { const el = $('#' + id, sh); return el ? el.value.trim() : ''; };
      const v = { type, title: val('nTi'), body: val('nB'), tags: val('nTg').split(/[,\s]+/).map(s => s.replace(/^#/, '').toLowerCase()).filter(Boolean), pin: $('#nPin', sh).getAttribute('aria-checked') === 'true' };
      if (type === 'decision') Object.assign(v, { reason: val('nRe'), alts: val('nAl'), review: val('nRv'), outcome: val('nOu') });
      if (!v.title && !v.body) { toast('Write something first'); return; }
      if (!v.title) v.title = v.body.split('\n')[0].slice(0, 60);
      const s = await put('notes', Object.assign({}, n, v));
      if (type === 'decision' && v.review) await upsertTaskFromSource('decision', s.id + ':' + v.review, { title: 'Review decision: ' + v.title, due: v.review, cat: 'Personal', tags: ['decision'] }, { update: false });
      closeSheet(); toast('Saved');
      if (n.id) bus.refresh(); else location.hash = '#/notes/' + s.id;
    };
  });
}

async function renderNote(root, id) {
  const n = await get('notes', id);
  if (!n) { root.innerHTML = '<header class="top"><a class="disc" href="#/notes" aria-label="Back">' + icon('back', 22) + '</a></header><p class="empty">Not found.</p>'; return; }
  const block = (label, v) => v ? '<h2>' + esc(label) + '</h2><p class="ci-note">' + esc(v) + '</p>' : '';
  root.innerHTML = '<header class="top"><a class="disc" href="#/notes" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b>' + esc(NTYPES[n.type]) + '</b></div><button class="disc" type="button" id="nEd" aria-label="Edit">' + icon('edit', 20) + '</button></header>' +
    '<section class="card"><h1 class="note-title">' + esc(n.title) + '</h1>' +
    (n.type === 'decision' ? block('Decision', n.body) + block('Why', n.reason) + block('Alternatives', n.alts) + (n.review ? '<h2>Review</h2><p class="ci-note">' + esc(dayLabel(n.review)) + '</p>' : '') + block('Outcome', n.outcome) : '<p class="ci-note">' + esc(n.body) + '</p>') +
    ((n.tags || []).length ? '<p class="hint">' + n.tags.map(t => '#' + esc(t)).join(' ') + '</p>' : '') + '<p class="hint">Updated ' + esc(dayLabel(new Date(n.up).toISOString().slice(0, 10))) + '</p></section>' +
    '<div class="row2"><button class="btn" type="button" id="nCp">' + icon('copy', 18) + 'Copy text</button><button class="btn danger" type="button" id="nDel">' + icon('trash', 18) + 'Delete</button></div>';
  $('#nEd', root).onclick = () => noteForm(n);
  $('#nCp', root).onclick = async () => toast((await copyText(n.type === 'decision' ? [n.title, n.body, n.reason].filter(Boolean).join('\n') : n.body)) ? 'Copied' : 'Copy failed');
  $('#nDel', root).onclick = async () => {
    if (!(await confirmBox('Delete this ' + NTYPES[n.type].toLowerCase() + '?', n.title, 'Delete', true))) return;
    await patch('notes', id, { del: 1 }); location.hash = '#/notes';
    toast('Deleted', 'Undo', async () => { await patch('notes', id, { del: 0 }); bus.refresh(); });
  };
}

/* ---------- goals ---------- */
export const quarterOf = d => d.slice(0, 4) + '-Q' + (Math.floor((+d.slice(5, 7) - 1) / 3) + 1);
const qLabel = q => q.replace('-Q', ' · Q');
async function goalTasks(id) { return (await db.tasks.where('src').equals('goal').toArray()).filter(t => !t.del && String(t.srcId).indexOf(id + ':') === 0); }

export async function renderGoals(root) {
  const q = quarterOf(today());
  const goals = (await all('goals')).filter(g => g.quarter === q);
  const main = goals.find(g => g.main), sup = goals.filter(g => !g.main).sort((a, b) => a.cr - b.cr).slice(0, 2);
  const past = (await all('goals')).filter(g => g.quarter < q).sort((a, b) => a.quarter < b.quarter ? 1 : -1);
  const card = async (g, label, isMain) => {
    if (!g) return '<section class="card"><h2>' + label + '</h2><button class="slot" type="button" data-new="' + (isMain ? 1 : 0) + '"><span class="pri off">+</span>Set ' + label.toLowerCase() + '</button></section>';
    const ts = await goalTasks(g.id), open = ts.filter(t => t.status === 'open');
    return '<section class="card"><h2>' + label + '<button class="more" type="button" data-edit="' + g.id + '">Edit</button></h2><h3 class="goal-t">' + esc(g.title) + '</h3>' + (g.why ? '<p class="muted">' + esc(g.why) + '</p>' : '') +
      '<div class="prog"><span class="bar"><i style="width:' + (g.progress || 0) + '%"></i></span><b>' + (g.progress || 0) + '%</b><button class="disc sm" type="button" data-pg="' + g.id + ':-10" aria-label="Less progress">−</button><button class="disc sm" type="button" data-pg="' + g.id + ':10" aria-label="More progress">+</button></div>' +
      '<div class="lbl">Next actions</div>' + (open.length ? open.map(taskRow).join('') : '<p class="empty">What is the next small step?</p>') +
      '<button class="btn sm wide" type="button" data-act="' + g.id + '">' + icon('plus', 16) + 'Add next action</button></section>';
  };
  let h = '<header class="top"><a class="disc" href="#/notes" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b class="title">' + qLabel(q) + '</b></div><span class="disc ghost"></span></header>';
  h += await card(main, 'Main goal', true) + await card(sup[0], 'Supporting goal', false) + await card(sup[1], 'Supporting goal', false);
  if (past.length) h += '<section class="card"><h2>Earlier quarters</h2>' + past.map(g => '<div class="vrow"><span class="sicon">' + icon('target', 20) + '</span><span class="vt"><b>' + esc(g.title) + '</b><small>' + esc(qLabel(g.quarter)) + (g.main ? ' · main' : '') + ' · ' + (g.progress || 0) + '%</small></span></div>').join('') + '</section>';
  root.innerHTML = h;
  bindTaskActions(root);
  root.onclick = async e => {
    const nw = e.target.closest('[data-new]'); if (nw) return goalForm(null, q, nw.dataset.new === '1');
    const ed = e.target.closest('[data-edit]'); if (ed) return goalForm(await get('goals', ed.dataset.edit), q);
    const pg = e.target.closest('[data-pg]'); if (pg) { const [id, d] = pg.dataset.pg.split(':'); const g = await get('goals', id); await patch('goals', id, { progress: Math.max(0, Math.min(100, (g.progress || 0) + +d)) }); bus.refresh(); return; }
    const ac = e.target.closest('[data-act]'); if (ac) {
      const g = await get('goals', ac.dataset.act);
      openSheet('Next action', '<form id="gaF" autocomplete="off"><input class="field" id="gaT" autofocus placeholder="Smallest next step"><div class="grid2"><div><label class="lbl" for="gaD">When</label><input class="field" type="date" id="gaD"></div><div></div></div><button class="btn primary wide" type="submit">Add to tasks</button></form>', sh => {
        $('#gaF', sh).onsubmit = async ev => { ev.preventDefault(); const t = $('#gaT', sh).value.trim(); if (!t) return; await addTask({ title: t, due: $('#gaD', sh).value, cat: 'Personal', tags: ['goal'], src: 'goal', srcId: g.id + ':' + uid() }); closeSheet(); bus.refresh(); };
      });
    }
  };
}

function goalForm(g, q, isMain) {
  g = g || { title: '', why: '', progress: 0, quarter: q, main: !!isMain };
  openSheet(g.id ? 'Edit goal' : (g.main ? 'Main goal' : 'Supporting goal'), '<form id="goF" autocomplete="off"><label class="lbl" for="goT">Goal</label><input class="field" id="goT" required autofocus value="' + esc(g.title) + '">' +
    '<label class="lbl" for="goW">Why it matters</label><textarea class="field" id="goW" rows="2">' + esc(g.why) + '</textarea>' +
    '<div class="row2 stick">' + (g.id ? '<button class="btn danger" type="button" id="goDel">Remove</button>' : '<button class="btn" type="button" data-cancel>Cancel</button>') + '<button class="btn primary" type="submit">Save</button></div></form>', sh => {
    const c = sh.querySelector('[data-cancel]'); if (c) c.onclick = closeSheet;
    const d = $('#goDel', sh); if (d) d.onclick = async () => { closeSheet(); if (await confirmBox('Remove this goal?', g.title, 'Remove', true)) { await patch('goals', g.id, { del: 1 }); bus.refresh(); } };
    $('#goF', sh).onsubmit = async e => { e.preventDefault(); await put('goals', Object.assign({}, g, { title: $('#goT', sh).value.trim(), why: $('#goW', sh).value.trim() })); closeSheet(); bus.refresh(); };
  });
}

registerSource({ table: 'notes', label: 'Notes', icon: 'note', title: r => r.title, sub: r => NTYPES[r.type] + ' · ' + preview(r).slice(0, 50), href: r => '#/notes/' + r.id });
registerSource({ table: 'goals', label: 'Goals', icon: 'target', title: r => r.title, sub: r => qLabel(r.quarter) + ' · ' + (r.progress || 0) + '%', href: () => '#/goals' });
