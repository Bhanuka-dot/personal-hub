/* Vault screens: setup, PIN lock, list, document view, settings. */
import { esc, icon, dayLabel, today, $, $$ } from '../js/util.js';
import { openSheet, closeSheet, toast, confirmBox, saveFile, copyText } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { getSetting, setSetting } from '../js/db.js';
import {
  KINDS, kindLabel, REMIND_CHOICES, isSetup, isUnlocked, vaultSupported, setupVault, unlock, waitSeconds, recoverWithCode,
  changePin, showRecovery, lock, docs, doc, saveDoc, setDocFlags, deleteDoc, undeleteDoc, addFile, filesOf, fileUrl, fileBlob,
  removeFile, statusOf, lockAt, setHold, getFolders, addFolder, folderOf, kindForFolder, ID_KINDS
} from '../js/vault.js';
import { prepareFile, pickRaw } from '../js/image.js';

const back = href => '<a class="disc" href="' + href + '" aria-label="Back">' + icon('back', 22) + '</a>';
const masked = n => { n = String(n || ''); return n.length > 4 ? '•••• ' + n.slice(-4) : n; };
let tick = null;

/* ---------- PIN pad ---------- */
function pinPad(root, o) {
  root.innerHTML = '<section class="pin-wrap"><span class="sicon big">' + icon('lock', 28) + '</span><h1>' + esc(o.title) + '</h1><p class="muted">' + esc(o.sub || '') + '</p>' +
    '<div class="dots" aria-hidden="true">' + '<i></i>'.repeat(6) + '</div><p class="pin-msg" role="alert"></p>' +
    '<div class="pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => '<button type="button" data-k="' + n + '">' + n + '</button>').join('') +
    (o.extra ? '<button type="button" class="pad-link" data-extra>' + esc(o.extra) + '</button>' : '<span></span>') +
    '<button type="button" data-k="0">0</button><button type="button" data-k="del" aria-label="Delete digit">' + icon('back', 22) + '</button></div></section>';
  let pin = '', busy = false;
  const dots = $$('.dots i', root), msg = $('.pin-msg', root);
  const draw = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
  const press = async k => {
    if (busy) return;
    if (k === 'del') pin = pin.slice(0, -1); else if (pin.length < 6) pin += k;
    draw();
    if (pin.length === 6) {
      busy = true; msg.textContent = o.busyText || 'Checking…'; root.classList.add('busy');
      const err = await o.onPin(pin);
      busy = false; root.classList.remove('busy');
      if (err) { msg.textContent = err; pin = ''; draw(); const d = $('.dots', root); if (d) { d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); } }
    }
  };
  root.querySelector('.pad').addEventListener('click', e => { const b = e.target.closest('[data-k]'); if (b) press(b.dataset.k); });
  const ex = root.querySelector('[data-extra]'); if (ex) ex.onclick = o.onExtra;
  const kb = e => { if (!document.body.contains(root.querySelector('.pad'))) { document.removeEventListener('keydown', kb); return; } if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); };
  document.addEventListener('keydown', kb);
  return { message: t => { msg.textContent = t; } };
}

/* ---------- entry ---------- */
export async function renderVault(root, sub) {
  clearInterval(tick);
  if (!vaultSupported()) { root.innerHTML = '<header class="top"><div class="top-t left"><b class="title">Documents</b></div></header><section class="card"><p>Encryption needs the app to run from its https link (GitHub Pages) or localhost. Open it from the installed icon.</p></section>'; return; }
  if (!(await isSetup())) return renderSetup(root);
  if (!isUnlocked()) return renderLocked(root);
  if (sub === 'settings') return renderSettings(root);
  if (sub && sub.indexOf('f-') === 0) return renderFolder(root, decodeURIComponent(sub.slice(2)));
  if (sub) return renderDoc(root, sub);
  return renderList(root);
}

function startTick(root) {
  const el = $('#lockIn', root); if (!el) return;
  const upd = () => { const s = Math.max(0, Math.round((lockAt() - Date.now()) / 1000)); el.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  upd(); tick = setInterval(() => { if (!document.body.contains(el)) { clearInterval(tick); return; } upd(); }, 1000);
}
const head = (title, left, extra) => '<header class="top">' + (left || '') + '<div class="top-t' + (left ? '' : ' left') + '"><b class="title">' + esc(title) + '</b></div>' +
  (extra || '') + '<button class="disc" type="button" id="lockNow" aria-label="Lock vault">' + icon('lock', 20) + '<small id="lockIn" class="lock-in"></small></button></header>';
function bindHead(root) { const b = $('#lockNow', root); if (b) b.onclick = () => { lock(); toast('Documents locked'); }; startTick(root); }

/* ---------- setup ---------- */
function renderSetup(root) {
  root.innerHTML = '<header class="top"><div class="top-t left"><b class="title">Documents</b></div></header>' +
    '<section class="card"><h2>' + icon('shield', 18) + 'Before you start</h2><ul class="steps">' +
    '<li>Documents and photos are encrypted on this device with a 6-digit PIN (AES-256).</li>' +
    '<li>A <b>recovery code</b> waits in Vault settings. Save it once: without the PIN or the code, nobody can open the vault, including you.</li>' +
    '<li>Expiry dates and document types stay readable so reminders work while locked. Names and numbers never do.</li></ul>' +
    '<button class="btn primary wide" type="button" id="vStart">' + icon('key', 18) + 'Set a PIN</button></section>';
  $('#vStart', root).onclick = () => choosePin(root, async pin => {
    root.innerHTML = '<section class="pin-wrap"><span class="sicon big">' + icon('lock', 28) + '</span><h1>Creating vault…</h1><p class="muted">Generating keys. This takes a second.</p></section>';
    await setupVault(pin);
    await setSetting('recoverySeen', false);
    toast('Documents ready'); location.hash = '#/vault'; bus.refresh();
  }, 'Choose a 6-digit PIN', 'Avoid birthdays and 123456.');
}
function choosePin(root, done, title, sub) {
  let first = '';
  const ask = () => pinPad(root, {
    title: first ? 'Repeat the PIN' : title, sub: first ? 'Type it once more.' : sub, busyText: ' ',
    onPin: async pin => {
      if (!first) { if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321') return 'Too easy to guess. Pick another.'; first = pin; ask(); return null; }
      if (pin !== first) { first = ''; ask(); toast('PINs did not match. Start again.'); return null; }
      await done(pin); return null;
    }
  });
  ask();
}
function showRecoveryScreen(root, code, isNew) {
  root.innerHTML = '<header class="top"><div class="top-t left"><b class="title">Recovery code</b></div></header><section class="card">' +
    '<p class="muted">This code opens the vault if you forget your PIN. Keep it <b>outside this phone</b>: print it, or save it in another device’s notes.</p>' +
    '<p class="rec-code" id="recCode">' + esc(code) + '</p>' +
    '<div class="row2"><button class="btn" type="button" id="recCopy">' + icon('copy', 18) + 'Copy</button><button class="btn" type="button" id="recSave">' + icon('up', 18) + 'Save as file</button></div>' +
    (isNew ? '<label class="check"><input type="checkbox" id="recOk"> I saved it somewhere safe</label><button class="btn primary wide" type="button" id="recDone" disabled>Open vault</button>' : '<a class="btn primary wide" href="#/vault/settings">Done</a>') + '</section>';
  $('#recCopy', root).onclick = async () => toast((await copyText(code)) ? 'Copied' : 'Copy failed. Write it down.');
  $('#recSave', root).onclick = () => saveFile('PersonalHub_Vault_RecoveryCode.txt', 'Personal Hub vault recovery code\n\n' + code + '\n\nKeep this private. It opens your vault if you forget the PIN.\n', 'text/plain');
  if (isNew) { const ok = $('#recOk', root), d = $('#recDone', root); ok.onchange = () => { d.disabled = !ok.checked; }; d.onclick = () => { location.hash = '#/vault'; bus.refresh(); }; }
}

/* ---------- locked ---------- */
async function renderLocked(root) {
  const w = await waitSeconds();
  const pad = pinPad(root, {
    title: 'Documents locked', sub: 'Enter your 6-digit PIN', extra: 'Forgot?', busyText: 'Unlocking…',
    onPin: async pin => {
      const r = await unlock(pin);
      if (r === 'ok') { bus.refresh(); return null; }
      if (r === 'wait') return 'Too many tries. Wait ' + (await waitSeconds()) + ' s.';
      const ws = await waitSeconds();
      return ws ? 'Wrong PIN. Wait ' + ws + ' s before trying again.' : 'Wrong PIN';
    },
    onExtra: () => recoverySheet()
  });
  if (w) pad.message('Too many tries. Wait ' + w + ' s.');
}
function recoverySheet() {
  openSheet('Use recovery code', '<form id="rcF" autocomplete="off"><p class="muted">Enter your recovery code, then choose a new PIN. Your documents stay as they are.</p>' +
    '<label class="lbl" for="rcCode">Recovery code</label><input class="field mono" id="rcCode" autocapitalize="characters" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autofocus>' +
    '<div class="grid2"><div><label class="lbl" for="rcP1">New PIN</label><input class="field" id="rcP1" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{6}"></div>' +
    '<div><label class="lbl" for="rcP2">Repeat</label><input class="field" id="rcP2" type="password" inputmode="numeric" maxlength="6" pattern="[0-9]{6}"></div></div>' +
    '<p class="pin-msg" id="rcMsg" role="alert"></p><button class="btn primary wide" type="submit">Unlock and set PIN</button></form>', sh => {
    $('#rcF', sh).onsubmit = async e => {
      e.preventDefault();
      const p1 = $('#rcP1', sh).value, p2 = $('#rcP2', sh).value, m = $('#rcMsg', sh);
      if (!/^\d{6}$/.test(p1)) { m.textContent = 'PIN must be 6 digits.'; return; }
      if (p1 !== p2) { m.textContent = 'PINs do not match.'; return; }
      m.textContent = 'Checking…';
      const r = await recoverWithCode($('#rcCode', sh).value, p1);
      if (r === 'ok') { closeSheet(); toast('Documents open · new PIN set'); bus.refresh(); }
      else m.textContent = r === 'wait' ? 'Too many tries. Wait ' + (await waitSeconds()) + ' s.' : 'That code is not right.';
    };
  });
}

/* ---------- list ---------- */
function docRow(d) {
  const st = statusOf(d), k = KINDS[d.kind] || KINDS.other, x = d.data || {};
  return '<a class="vrow" href="#/vault/' + d.id + '"><span class="sicon">' + icon(k.icon, 20) + '</span><span class="vt"><b>' + esc(x.title || k.label) + '</b><small>' + [x.title && x.title !== k.label ? k.label : '', x.number ? masked(x.number) : '', x.holder || ''].filter(Boolean).map(esc).join(' · ') + '</small></span>' +
    '<span class="st st-' + st.key + '">' + esc(d.expiry && st.key === 'valid' ? dayLabel(d.expiry) : st.label) + '</span></a>';
}
const FICON = { 'CV': 'person', 'Certificates': 'star', 'Receipts': 'receipt', 'IDs & Visas': 'card', 'Other': 'doc' };
async function renderList(root) {
  const recSeen = await getSetting('recoverySeen', true);
  const list = docs(), folders = await getFolders();
  let h = head('Documents', '<a class="disc" href="#/apps" aria-label="Back">' + icon('back', 22) + '</a>', '<a class="disc" href="#/vault/settings" aria-label="Documents settings">' + icon('gear', 20) + '</a>');
  if (!recSeen) h += '<a class="strip warn" href="#/vault/settings"><span class="sicon">' + icon('key', 20) + '</span><div><b>Save your recovery code</b><small>Opens Documents if you forget the PIN</small></div>' + icon('chev', 18) + '</a>';
  h += '<div class="apps">' + folders.map(f => { const n = list.filter(d => folderOf(d) === f).length; return '<a class="app-t folder" href="#/vault/f-' + encodeURIComponent(f) + '"><span class="ai">' + icon(FICON[f] || 'doc', 24) + '</span><span><b>' + esc(f) + '</b><small>' + n + ' item' + (n === 1 ? '' : 's') + '</small></span></a>'; }).join('') +
    '<button class="app-t folder add-f" type="button" id="fNew"><span class="ai">' + icon('plus', 24) + '</span><span><b>New folder</b><small>e.g. Payslips</small></span></button></div>';
  const soon = list.filter(d => ['expired', 'expiring'].indexOf(statusOf(d).key) >= 0);
  if (soon.length) h += '<section class="card"><h2>Expiring<span class="count">' + soon.length + '</span></h2>' + soon.map(docRow).join('') + '</section>';
  const recent = list.slice().sort((a, b) => b.up - a.up).slice(0, 6);
  h += '<section class="card"><h2>Recent</h2>' + (recent.length ? recent.map(docRow).join('') : '<p class="empty">Open a folder and add your CV, a certificate or a receipt.</p>') + '</section>';
  root.innerHTML = h;
  bindHead(root);
  $('#fNew', root).onclick = () => openSheet('New folder', '<form id="nfF"><input class="field" id="nfN" autofocus placeholder="Folder name"><button class="btn primary wide" type="submit">Create</button></form>', sh => {
    $('#nfF', sh).onsubmit = async e => { e.preventDefault(); const n = $('#nfN', sh).value.trim().slice(0, 30); if (!n) return; await addFolder(n); closeSheet(); bus.refresh(); };
  });
}
async function renderFolder(root, f) {
  const list = docs().filter(d => folderOf(d) === f).sort((a, b) => b.up - a.up);
  root.innerHTML = head(f, '<a class="disc" href="#/vault" aria-label="Back">' + icon('back', 22) + '</a>') +
    '<button class="btn primary wide" type="button" id="vAdd">' + icon('plus', 18) + 'Add to ' + esc(f) + '</button>' +
    '<section class="card">' + (list.length ? list.map(docRow).join('') : '<p class="empty">Nothing here yet. Add a photo or PDF.</p>') + '</section>';
  bindHead(root);
  $('#vAdd', root).onclick = () => f === 'IDs & Visas' ? kindPicker(f) : docForm(null, kindForFolder(f), f);
}
function kindPicker(folder) {
  openSheet('What is it?', '<div class="kinds">' + ID_KINDS.concat(['emergency']).map(k => '<button type="button" class="kind" data-kind="' + k + '"><span class="sicon">' + icon(KINDS[k].icon, 22) + '</span>' + esc(KINDS[k].label) + '</button>').join('') + '</div>', sh => {
    $$('[data-kind]', sh).forEach(b => b.onclick = () => { closeSheet(); docForm(null, b.dataset.kind, folder); });
  });
}

/* ---------- form ---------- */
function docForm(id, kind, folder) {
  const cur = id ? doc(id) : null;
  kind = cur ? cur.kind : kind;
  folder = cur ? folderOf(cur) : folder || 'Other';
  const isId = ID_KINDS.indexOf(kind) >= 0;
  const k = KINDS[kind] || KINDS.other;
  const x = cur ? cur.data : { title: isId || kind === 'emergency' ? k.label : '', fields: (k.fields || []).map(f => ({ k: f, v: '' })) };
  const remind = cur ? (cur.remind || []) : k.remind.slice();
  const fieldRow = f => '<div class="kv-row"><input class="field" data-fk placeholder="Label" value="' + esc(f.k) + '"><input class="field" data-fv placeholder="Value" value="' + esc(f.v) + '"><button class="disc sm" type="button" data-rmf aria-label="Remove field">' + icon('x', 16) + '</button></div>';
  const hasExpiry = kind !== 'emergency';
  openSheet((id ? 'Edit ' : 'New ') + k.label.toLowerCase(), '<form id="dF" autocomplete="off">' +
    '<label class="lbl" for="dTitle">Name</label><input class="field" id="dTitle" required placeholder="' + (kind === 'cv' ? 'e.g. CV 2026' : kind === 'receipt' ? 'e.g. Laptop receipt' : kind === 'cert' ? 'e.g. First aid certificate' : '') + '" value="' + esc(x.title || '') + '">' +
    (!isId ? (kind === 'emergency' ? '' : '<div class="grid2"><div><label class="lbl" for="dIssued">Date</label><input class="field" type="date" id="dIssued" value="' + esc(x.issued || '') + '"></div><div><label class="lbl" for="dExp">Expires (optional)</label><input class="field" type="date" id="dExp" value="' + esc(cur ? cur.expiry : '') + '"></div></div>') :
      '<label class="lbl" for="dHolder">Holder</label><input class="field" id="dHolder" value="' + esc(x.holder || '') + '">' +
      '<label class="lbl" for="dNum">Number</label><input class="field mono" id="dNum" autocapitalize="characters" value="' + esc(x.number || '') + '">' +
      '<label class="lbl" for="dIss">Issued by / country</label><input class="field" id="dIss" value="' + esc(x.issuer || '') + '">' +
      '<div class="grid2"><div><label class="lbl" for="dIssued">Issued</label><input class="field" type="date" id="dIssued" value="' + esc(x.issued || '') + '"></div>' +
      '<div><label class="lbl" for="dExp">Expires</label><input class="field" type="date" id="dExp" value="' + esc(cur ? cur.expiry : '') + '"></div></div>') +
    (hasExpiry ? '<div class="lbl">Remind me before expiry</div><div class="chips" id="dRem">' + REMIND_CHOICES.map(n => '<button type="button" class="chip tog" data-d="' + n + '" aria-pressed="' + (remind.indexOf(n) >= 0) + '">' + n + ' days</button>').join('') + '</div>' : '') +
    (!isId && kind !== 'emergency' ? '<div class="lbl">Folder</div><p class="muted">' + esc(folder) + '</p>' : '') +
    '<div class="lbl">' + (kind === 'emergency' ? 'Details' : 'Extra fields') + '</div><div id="dFields">' + (x.fields || []).map(fieldRow).join('') + '</div>' +
    '<button class="btn sm wide" type="button" id="dAddF">' + icon('plus', 16) + 'Add field</button>' +
    '<label class="lbl" for="dNotes">Notes</label><textarea class="field" id="dNotes" rows="3">' + esc(x.notes || '') + '</textarea>' +
    '<div class="row2 stick"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn primary" type="submit">Save</button></div></form>', sh => {
    $$('#dRem .tog', sh).forEach(b => b.onclick = () => b.setAttribute('aria-pressed', b.getAttribute('aria-pressed') !== 'true'));
    $('#dAddF', sh).onclick = () => $('#dFields', sh).insertAdjacentHTML('beforeend', fieldRow({ k: '', v: '' }));
    $('#dFields', sh).addEventListener('click', e => { const r = e.target.closest('[data-rmf]'); if (r) r.closest('.kv-row').remove(); });
    sh.querySelector('[data-cancel]').onclick = closeSheet;
    const val = s => { const el = $(s, sh); return el ? el.value.trim() : ''; };
    $('#dF', sh).onsubmit = async e => {
      e.preventDefault();
      const data = { title: val('#dTitle') || k.label, holder: val('#dHolder'), number: val('#dNum'), issuer: val('#dIss'), issued: val('#dIssued'), notes: val('#dNotes'),
        fields: $$('.kv-row', sh).map(r => ({ k: r.querySelector('[data-fk]').value.trim(), v: r.querySelector('[data-fv]').value.trim() })).filter(f => f.k || f.v) };
      const rem = $$('#dRem .tog', sh).filter(b => b.getAttribute('aria-pressed') === 'true').map(b => +b.dataset.d);
      if (!isId && val('#dExp') && !rem.length) rem.push(30, 7);
      const saved = await saveDoc({ id, kind, folder, expiry: val('#dExp'), remind: rem, renewing: cur ? cur.renewing : false, archived: cur ? cur.archived : false, data });
      closeSheet(); toast(id ? 'Saved' : 'Added · encrypted');
      if (id) bus.refresh(); else location.hash = '#/vault/' + saved.id;
    };
  });
}

/* ---------- document view ---------- */
async function renderDoc(root, id) {
  const d = doc(id);
  if (!d) { root.innerHTML = head('Documents', back('#/vault')) + '<section class="card"><p class="empty">That document no longer exists.</p></section>'; bindHead(root); return; }
  const x = d.data || {}, k = KINDS[d.kind] || KINDS.other, st = statusOf(d);
  const files = await filesOf(id);
  const line = (label, v, secret) => v ? '<div class="fld"><span class="fl">' + esc(label) + '</span><span class="fv' + (secret ? ' mono' : '') + '"' + (secret ? ' data-secret="' + esc(v) + '"' : '') + '>' + esc(secret ? masked(v) : v) + '</span>' +
    (secret ? '<button class="disc sm" type="button" data-reveal aria-label="Show ' + esc(label) + '">' + icon('search', 16) + '</button>' : '') +
    '<button class="disc sm" type="button" data-copy="' + esc(v) + '" aria-label="Copy ' + esc(label) + '">' + icon('copy', 16) + '</button></div>' : '';
  let h = head(k.label, back('#/vault/f-' + encodeURIComponent(folderOf(d))));
  h += '<section class="hero static"><p class="eyebrow">' + esc(k.label) + '</p><h1>' + esc(x.title || k.label) + '</h1><div class="chips"><span class="st st-' + st.key + '">' + esc(st.label) + '</span>' +
    (d.expiry ? '<span class="chip">' + icon('cal', 14) + 'Expires ' + esc(dayLabel(d.expiry)) + '</span>' : '') + '</div></section>';
  h += '<section class="card"><h2>Details</h2>' + line('Holder', x.holder) + line('Number', x.number, true) + line('Issued by', x.issuer) + line('Issued', x.issued ? dayLabel(x.issued) : '') + line('Expires', d.expiry ? dayLabel(d.expiry) : '') +
    (x.fields || []).map(f => line(f.k || 'Field', f.v)).join('') + (x.notes ? '<p class="ci-note">' + esc(x.notes) + '</p>' : '') +
    (d.remind && d.remind.length ? '<p class="hint">Reminders: ' + d.remind.slice().sort((a, b) => b - a).join(' / ') + ' days before expiry</p>' : '') + '</section>';
  h += '<section class="card"><h2>Photos and files<span class="count">' + files.length + '</span></h2><div class="thumbs" id="thumbs">' +
    files.map(f => '<button type="button" class="thumb" data-file="' + f.id + '" data-mime="' + esc(f.mime) + '" aria-label="Open ' + esc(f.name || 'file') + '">' + (f.mime === 'application/pdf' ? icon('doc', 28) + '<small>PDF</small>' : '') + '</button>').join('') +
    '</div><button class="btn wide" type="button" id="dPhoto">' + icon('camera', 18) + 'Add photo or PDF</button></section>';
  h += '<div class="row2"><button class="btn" type="button" id="dEdit">' + icon('edit', 18) + 'Edit</button><button class="btn" type="button" id="dRenew">' + (d.renewing ? 'Renewal done' : 'Mark renewing') + '</button></div>' +
    '<div class="row2"><button class="btn" type="button" id="dArch">' + icon('archive', 18) + (d.archived ? 'Unarchive' : 'Archive') + '</button><button class="btn danger" type="button" id="dDel">' + icon('trash', 18) + 'Delete</button></div>';
  root.innerHTML = h;
  bindHead(root);
  for (const f of files) if (f.mime !== 'application/pdf') { const u = await fileUrl(f.id); const b = root.querySelector('[data-file="' + f.id + '"]'); if (b && u) b.style.backgroundImage = 'url(' + u + ')'; }
  root.onclick = async e => {
    const c = e.target.closest('[data-copy]'); if (c) { toast((await copyText(c.dataset.copy)) ? 'Copied' : 'Copy failed'); return; }
    const r = e.target.closest('[data-reveal]'); if (r) { const v = r.parentNode.querySelector('[data-secret]'); v.textContent = v.textContent === v.dataset.secret ? masked(v.dataset.secret) : v.dataset.secret; return; }
    const t = e.target.closest('[data-file]'); if (t) viewFile(t.dataset.file, t.dataset.mime, id);
  };
  $('#dPhoto', root).onclick = async () => {
    setHold(true);
    let f, p;
    try {
      f = await pickRaw('image/*,application/pdf'); if (!f) return;
      toast('Encrypting…');
      p = await prepareFile(f);
    } finally { setHold(false); }
    if (!p || p.error) { toast(p ? p.error : 'Nothing added'); return; }
    await addFile(id, p.buf, p.mime, p.name); toast('Added · ' + Math.round(p.buf.byteLength / 1024) + ' KB encrypted'); bus.refresh();
  };
  $('#dEdit', root).onclick = () => docForm(id);
  $('#dRenew', root).onclick = async () => { await setDocFlags(id, { renewing: !d.renewing }); bus.refresh(); };
  $('#dArch', root).onclick = async () => { await setDocFlags(id, { archived: !d.archived }); toast(d.archived ? 'Unarchived' : 'Archived'); bus.refresh(); };
  $('#dDel', root).onclick = async () => {
    if (!(await confirmBox('Delete this document?', 'Its photos are deleted too.', 'Delete', true))) return;
    await deleteDoc(id); location.hash = '#/vault';
    toast('Deleted', 'Undo', async () => { await undeleteDoc(id); bus.refresh(); });
  };
}

async function viewFile(fileId, mime, docId) {
  if (mime === 'application/pdf') { const r = await fileBlob(fileId); if (r) saveFile(r.name || 'document.pdf', r.blob); return; }
  const u = await fileUrl(fileId); if (!u) return;
  const v = document.createElement('div'); v.className = 'viewer'; v.id = 'viewer';
  v.innerHTML = '<img src="' + u + '" alt="Document photo"><div class="viewer-bar"><button class="btn sm" type="button" data-vshare>' + icon('up', 16) + 'Share</button><button class="btn sm danger" type="button" data-vdel>' + icon('trash', 16) + 'Remove</button><button class="btn sm primary" type="button" data-vclose>Close</button></div>';
  document.body.appendChild(v);
  v.onclick = async e => {
    if (e.target.closest('[data-vshare]')) { const r = await fileBlob(fileId); if (r) saveFile(r.name || 'photo.jpg', r.blob); return; }
    if (e.target.closest('[data-vdel]')) { if (await confirmBox('Remove this photo?', 'It is deleted from the vault.', 'Remove', true)) { await removeFile(fileId); v.remove(); bus.refresh(); } return; }
    if (e.target.closest('[data-vclose]') || e.target === v || e.target.tagName === 'IMG') v.remove();
  };
}
export const closeViewer = () => { const v = document.getElementById('viewer'); if (v) v.remove(); };

/* ---------- settings ---------- */
function renderSettings(root) {
  root.innerHTML = head('Documents settings', back('#/vault')) +
    '<section class="card"><h2>Security</h2>' +
    '<button class="pick row" type="button" id="sPin"><span class="sicon">' + icon('key', 20) + '</span><span><b>Change PIN</b><small>Your documents stay as they are</small></span>' + icon('chev', 18) + '</button>' +
    '<button class="pick row" type="button" id="sRec"><span class="sicon">' + icon('shield', 20) + '</span><span><b>Show recovery code</b><small>Needs your PIN</small></span>' + icon('chev', 18) + '</button>' +
    '<button class="pick row" type="button" id="sLock"><span class="sicon">' + icon('lock', 20) + '</span><span><b>Lock now</b><small>Auto-lock: after 10 min unused</small></span>' + icon('chev', 18) + '</button></section>' +
    '<section class="card"><h2>What this protects</h2><ul class="steps"><li>Someone picking up your unlocked phone cannot read the vault without the PIN.</li>' +
    '<li>A 6-digit PIN has a million combinations. Someone with a copy of your backup file and a fast computer could try them all, so keep backup files private.</li>' +
    '<li>Expiry dates and document types are not encrypted, so reminders work while locked.</li></ul></section>';
  bindHead(root);
  $('#sLock', root).onclick = () => { lock(); toast('Documents locked'); };
  $('#sPin', root).onclick = () => pinSheet('Change PIN', async (oldPin, newPin) => (await changePin(oldPin, newPin)) ? 'Your PIN is changed' : null);
  $('#sRec', root).onclick = () => {
    openSheet('Show recovery code', '<form id="srF"><label class="lbl" for="srP">Current PIN</label><input class="field" id="srP" type="password" inputmode="numeric" maxlength="6" autofocus><p class="pin-msg" id="srM" role="alert"></p><button class="btn primary wide" type="submit">Show</button></form>', sh => {
      $('#srF', sh).onsubmit = async e => { e.preventDefault(); $('#srM', sh).textContent = 'Checking…'; const c = await showRecovery($('#srP', sh).value); if (!c) { $('#srM', sh).textContent = 'Wrong PIN'; return; } closeSheet(); await setSetting('recoverySeen', true); showRecoveryScreen(root, c, false); };
    });
  };
}
function pinSheet(title, fn) {
  openSheet(title, '<form id="cpF" autocomplete="off"><label class="lbl" for="cp0">Current PIN</label><input class="field" id="cp0" type="password" inputmode="numeric" maxlength="6" autofocus>' +
    '<div class="grid2"><div><label class="lbl" for="cp1">New PIN</label><input class="field" id="cp1" type="password" inputmode="numeric" maxlength="6"></div><div><label class="lbl" for="cp2">Repeat</label><input class="field" id="cp2" type="password" inputmode="numeric" maxlength="6"></div></div>' +
    '<p class="pin-msg" id="cpM" role="alert"></p><button class="btn primary wide" type="submit">Save</button></form>', sh => {
    $('#cpF', sh).onsubmit = async e => {
      e.preventDefault(); const m = $('#cpM', sh), a = $('#cp1', sh).value;
      if (!/^\d{6}$/.test(a)) { m.textContent = 'New PIN must be 6 digits.'; return; }
      if (a !== $('#cp2', sh).value) { m.textContent = 'New PINs do not match.'; return; }
      m.textContent = 'Saving…';
      const ok = await fn($('#cp0', sh).value, a);
      if (!ok) { m.textContent = 'Current PIN is wrong.'; return; }
      closeSheet(); toast(ok);
    };
  });
}
