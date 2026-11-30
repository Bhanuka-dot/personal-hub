/* Check list: ONE plain checklist (kind 'main') — add a line, tick it.
   Packing templates and per-trip packing lists live here too but are only reached from Travel. */
import { esc, icon, uid, $, $$ } from '../js/util.js';
import { all, get, put, patch, getSetting, setSetting } from '../js/db.js';
import { openSheet, closeSheet, toast, confirmBox } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { registerSource } from '../js/search.js';

export const LIST_KINDS = { shop: 'Shopping', packing: 'Packing', template: 'Packing template', other: 'Checklist' };
const PACK = ['Passport', 'Work permit / ID card', 'Tickets and booking emails offline', 'Phone charger', 'Power bank', 'Earphones', 'Laptop and charger', 'Medicines', 'Toiletries', 'Clothes', 'Sandals', 'Sunglasses', 'Gifts for family', 'Wallet and cards', 'House keys'];

async function seed() {
  const lists = await all('lists');
  let main = lists.find(l => l.kind === 'main');
  if (!main) main = await put('lists', { name: 'Check list', kind: 'main', items: [] });
  /* older named lists (Malé run etc.): move their open lines into the one check list, then remove them */
  const old = lists.filter(l => l.kind === 'shop' || l.kind === 'other');
  if (old.length) {
    const items = (main.items || []).slice();
    old.forEach(l => (l.items || []).filter(i => !i.done).forEach(i => items.push(Object.assign({}, i, { id: uid() }))));
    main = await patch('lists', main.id, { items });
    for (const l of old) await patch('lists', l.id, { del: 1 });
  }
  if (!lists.some(l => l.kind === 'template')) await put('lists', { name: 'Packing template', kind: 'template', items: PACK.map(t => ({ id: uid(), t, qty: '', pri: 0, done: false })) });
  return main;
}
export async function mainList() { return seed(); }
export async function packingTemplate() { await seed(); return (await all('lists')).find(l => l.kind === 'template'); }

/* "rice 5kg x2 !" -> {t:'Rice 5kg', qty:'2', pri:1} */
export function parseItem(s) {
  let t = ' ' + String(s || '').trim() + ' ', qty = '', pri = 0;
  t = t.replace(/ !(?= )/, () => { pri = 1; return ' '; });
  t = t.replace(/ [x×](\d{1,3})(?= )/i, (m, n) => { qty = n; return ' '; });
  t = t.replace(/\s+/g, ' ').trim();
  return { t: t ? t.charAt(0).toUpperCase() + t.slice(1) : '', qty, pri };
}
const sortItems = items => items.slice().sort((a, b) => (a.done - b.done) || (b.pri - a.pri) || 0);
export const openCount = l => (l.items || []).filter(i => !i.done).length;

export async function copyList(src, name, extra) {
  return put('lists', Object.assign({ name, kind: src.kind === 'template' ? 'packing' : src.kind, items: (src.items || []).map(i => ({ id: uid(), t: i.t, qty: i.qty, pri: i.pri, done: false })) }, extra || {}));
}

export async function renderLists(root, sub) {
  const main = await seed();
  return renderList(root, sub || main.id);
}

async function renderList(root, id) {
  const l = await get('lists', id);
  if (!l) { root.innerHTML = '<header class="top"><a class="disc" href="#/apps" aria-label="Back">' + icon('back', 22) + '</a></header><p class="empty">That list no longer exists.</p>'; return; }
  const items = sortItems(l.items || []), done = items.filter(i => i.done).length;
  const isTpl = l.kind === 'template';
  const isMain = l.kind === 'main';
  let h = '<header class="top"><a class="disc" href="' + (isMain ? '#/apps' : l.tripId ? '#/travel/' + l.tripId : '#/travel') + '" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b' + (isMain ? ' class="title"' : '') + '>' + esc(l.name) + '</b></div>' + (isMain ? '<span class="disc ghost"></span>' : '<button class="disc" type="button" id="lMenu" aria-label="List options">' + icon('gear', 20) + '</button>') + '</header>';
  h += '<form class="capture" id="iAdd" autocomplete="off"><input class="field" id="iIn" placeholder="Add a line… e.g. coffee x2 !" aria-label="Add item" enterkeyhint="done"><button class="disc lime" type="submit" aria-label="Add">' + icon('plus', 22) + '</button></form>';
  h += '<section class="card"><h2>' + (isTpl ? 'Template items' : items.length - done + ' to go') + (done ? '<span class="count">' + done + ' done</span>' : '') + '</h2>' +
    (items.length ? items.map(i => '<div class="trow' + (i.done ? ' is-done' : '') + '"><button class="tick" type="button" data-tick="' + i.id + '" aria-label="' + (i.done ? 'Untick ' : 'Tick ') + esc(i.t) + '">' + icon('check', 16) + '</button>' +
      '<button class="tmain" type="button" data-item="' + i.id + '"><b>' + esc(i.t) + '</b>' + (i.qty || i.pri ? '<small>' + (i.qty ? '× ' + esc(i.qty) : '') + (i.qty && i.pri ? '<i class="dot"></i>' : '') + (i.pri ? '<span class="late">Important</span>' : '') + '</small>' : '') + '</button></div>').join('')
      : '<p class="empty">Empty. Type above and press Enter.</p>') + '</section>';
  if (done) h += '<div class="row2"><button class="btn" type="button" id="lUntick">Untick all</button><button class="btn" type="button" id="lClear">Remove ticked</button></div>';
  root.innerHTML = h;
  const save = async its => { await patch('lists', id, { items: its }); bus.refresh(); };
  $('#iAdd', root).onsubmit = async e => {
    e.preventDefault(); const p = parseItem($('#iIn', root).value); if (!p.t) return;
    const cur = (await get('lists', id)).items || [];
    await save(cur.concat([{ id: uid(), t: p.t, qty: p.qty, pri: p.pri, done: false }]));
    setTimeout(() => { const i = document.getElementById('iIn'); if (i) i.focus(); }, 30);
  };
  root.onclick = async e => {
    const t = e.target.closest('[data-tick]');
    if (t) { const cur = (await get('lists', id)).items; cur.forEach(i => { if (i.id === t.dataset.tick) i.done = !i.done; }); await save(cur); return; }
    const it = e.target.closest('[data-item]'); if (it) itemSheet(id, it.dataset.item);
  };
  const ut = $('#lUntick', root); if (ut) ut.onclick = async () => { const cur = (await get('lists', id)).items; cur.forEach(i => { i.done = false; }); await save(cur); };
  const cl = $('#lClear', root); if (cl) cl.onclick = async () => {
    const before = (await get('lists', id)).items;
    await save(before.filter(i => !i.done));
    toast('Removed ' + before.filter(i => i.done).length, 'Undo', () => save(before));
  };
  if (!isMain) $('#lMenu', root).onclick = () => openSheet(l.name, '<button class="pick row" type="button" id="mRen"><span class="sicon">' + icon('edit', 20) + '</span><span><b>Rename</b></span></button>' +
    '<button class="pick row" type="button" id="mCopy"><span class="sicon">' + icon('copy', 20) + '</span><span><b>Duplicate</b><small>New list with the same items, all unticked</small></span></button>' +
    '<button class="pick row" type="button" id="mDel"><span class="sicon">' + icon('trash', 20) + '</span><span><b>Delete list</b></span></button>', sh => {
    $('#mRen', sh).onclick = () => { closeSheet(); listForm(l); };
    $('#mCopy', sh).onclick = async () => { const n = await copyList(l, l.name + ' (copy)', { kind: l.kind }); closeSheet(); location.hash = '#/lists/' + n.id; };
    $('#mDel', sh).onclick = async () => {
      closeSheet(); if (!(await confirmBox('Delete "' + l.name + '"?', (l.items || []).length + ' items will be removed.', 'Delete', true))) return;
      await patch('lists', id, { del: 1 }); location.hash = '#/travel';
      toast('List deleted', 'Undo', async () => { await patch('lists', id, { del: 0 }); bus.refresh(); });
    };
  });
}

function itemSheet(listId, itemId) {
  get('lists', listId).then(l => {
    const i = (l.items || []).find(x => x.id === itemId); if (!i) return;
    openSheet('Edit item', '<form id="itF" autocomplete="off"><label class="lbl" for="itT">Item</label><input class="field" id="itT" value="' + esc(i.t) + '">' +
      '<div class="grid2"><div><label class="lbl" for="itQ">Quantity</label><input class="field" id="itQ" value="' + esc(i.qty) + '" placeholder="e.g. 2 or 5kg"></div><div><label class="lbl">Important</label><button class="toggle" type="button" id="itP" role="switch" aria-checked="' + !!i.pri + '"><span></span><i class="sw"></i></button></div></div>' +
      '<div class="row2 stick"><button class="btn danger" type="button" id="itDel">' + icon('trash', 18) + 'Delete</button><button class="btn primary" type="submit">Save</button></div></form>', sh => {
      $('#itP', sh).onclick = e => { const b = e.currentTarget; b.setAttribute('aria-checked', b.getAttribute('aria-checked') !== 'true'); };
      $('#itF', sh).onsubmit = async e => {
        e.preventDefault(); const cur = (await get('lists', listId)).items;
        cur.forEach(x => { if (x.id === itemId) { x.t = $('#itT', sh).value.trim() || x.t; x.qty = $('#itQ', sh).value.trim(); x.pri = $('#itP', sh).getAttribute('aria-checked') === 'true' ? 1 : 0; } });
        await patch('lists', listId, { items: cur }); closeSheet(); bus.refresh();
      };
      $('#itDel', sh).onclick = async () => { const cur = (await get('lists', listId)).items; await patch('lists', listId, { items: cur.filter(x => x.id !== itemId) }); closeSheet(); bus.refresh(); };
    });
  });
}

registerSource({ table: 'lists', label: 'Lists', icon: 'tasks',
  title: r => r.name, sub: r => openCount(r) + ' open · ' + (LIST_KINDS[r.kind] || 'List'), href: r => '#/lists/' + r.id });

function listForm(l) {
  openSheet('Rename list', '<form id="lF" autocomplete="off"><label class="lbl" for="lName">Name</label><input class="field" id="lName" required autofocus value="' + esc(l.name) + '"><button class="btn primary wide" type="submit">Save</button></form>', sh => {
    $('#lF', sh).onsubmit = async e => { e.preventDefault(); const name = $('#lName', sh).value.trim(); if (!name) return; await patch('lists', l.id, { name }); closeSheet(); bus.refresh(); };
  });
}
