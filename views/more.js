/* More: modules, Call Home, backup, categories, install guide, privacy and limits. */
import { esc, icon, today, daysBetween, WD, timeLabel, $, $$ } from '../js/util.js';
import { getSetting, setSetting, all, dbOk } from '../js/db.js';
import { buildBackup, backupName, markBackedUp, lastBackup, previewRestore, applyRestore } from '../js/backup.js';
import { getCallHome, saveCallHome, nextWindowLabel, lastCalled } from '../js/callhome.js';
import { callHomeIcs } from '../js/ics.js';
import { saveFile, pickFile, toast, confirmBox } from '../js/ui.js';
import { DEFAULT_CATS } from './taskui.js';
import { bus } from '../js/bus.js';

const backTo = h => '<a class="disc" href="' + h + '" aria-label="Back">' + icon('back', 22) + '</a>';
const head = (t, withBack) => '<header class="top">' + backTo(withBack ? '#/more' : '#/apps') + '<div class="top-t"><b class="title">' + esc(t) + '</b></div><span class="disc ghost"></span></header>';
const link = (href, ic, t, sub) => '<a class="pick row" href="' + href + '"><span class="sicon">' + icon(ic, 20) + '</span><span><b>' + esc(t) + '</b><small>' + esc(sub) + '</small></span>' + icon('chev', 18) + '</a>';

export async function renderMore(root, sub) {
  if (sub === 'backup') return renderBackup(root);
  if (sub === 'callhome') return renderCallHome(root);
  if (sub === 'categories') return renderCats(root);
  if (sub === 'install') return renderInstall(root);
  if (sub === 'privacy') return renderPrivacy(root);
  const lb = await lastBackup(), ch = await getCallHome();
  root.innerHTML = head('Settings') +
    '<section class="card"><h2>Modules</h2>' + link('#/tasks/today', 'tasks', 'Daily Command', 'Tasks, calls, waiting on, review') +
    link('#/wallet', 'wallet', 'Wallet', 'Salary, Maldives and Sri Lanka spending, loans') +
    link('#/vault', 'lock', 'Documents', 'CV, certificates, receipts, IDs · PIN locked') +
    link('#/lists', 'tasks', 'Check list', 'One simple list: add a line, tick it') +
    link('#/travel', 'plane', 'Travel', 'Trips, flights and transfers, packing, prep tasks') +
    link('#/family', 'people', 'Family & Home', 'Birthdays, keep in touch, requests, gift ideas') +
    link('#/notes', 'note', 'Notes', 'Notes, ideas, lessons, decisions, snippets') +
    link('#/goals', 'target', 'Quarter goals', '1 main + 2 supporting, next actions') + '</section>' +
    '<section class="card"><h2>Setup</h2>' +
    link('#/more/callhome', 'phone', 'Call Home', ch.on ? nextWindowLabel(ch) || 'On' : 'Off') +
    link('#/more/categories', 'grid', 'Task categories', 'Edit the list') +
    link('#/more/backup', 'shield', 'Backup and restore', lb ? 'Last backup ' + (daysBetween(lb, today()) === 0 ? 'today' : daysBetween(lb, today()) + ' days ago') : 'No backup yet') +
    link('#/more/install', 'down', 'Install on iPhone and Mac', 'Add to Home Screen, offline use') +
    link('#/more/privacy', 'info', 'Privacy and limits', 'Where data lives, what iOS allows') + '</section>';
}

async function renderBackup(root) {
  const lb = await lastBackup();
  const n = (await all('tasks')).length;
  root.innerHTML = head('Backup', true) +
    '<section class="card"><h2>This device</h2><p class="muted">' + n + ' tasks · ' + (lb ? 'last backup ' + esc(lb) : 'never backed up') + '</p>' +
    '<button class="btn primary wide" type="button" id="bSave">' + icon('up', 18) + 'Save backup file</button>' +
    '<button class="btn wide" type="button" id="bLoad">' + icon('down', 18) + 'Restore from file</button>' +
    '<p class="hint">iPhone: Save backup opens the share sheet → <b>Save to Files</b> or AirDrop to your Mac. Restore merges: records are matched by id and the newer edit wins. Nothing is wiped.</p>' +
    '<p class="hint">Back up every week. Deleting the Home Screen icon or clearing Safari website data deletes everything stored here.</p></section>';
  $('#bSave', root).onclick = async () => {
    try { const ok = await saveFile(backupName(), await buildBackup()); if (ok) { await markBackedUp(); toast('Backup saved'); renderBackup(root); } }
    catch (e) { toast('Backup failed. Try again.'); }
  };
  $('#bLoad', root).onclick = async () => {
    const txt = await pickFile('.json,application/json'); if (txt == null) return;
    const p = await previewRestore(txt);
    if (!p) { toast('That file is not a Personal Hub backup'); return; }
    if (!p.sum.added && !p.sum.updated) { toast('Nothing new in that backup'); return; }
    const vnote = p.vaultSkipped ? ' The backup has a different vault (other PIN); its documents are skipped so this device’s vault stays intact.' : '';
    const note = vnote + (p.newer ? ' The file is from a newer app version; update the app first if anything looks missing.' : '');
    if (!(await confirmBox('Restore this backup?', p.sum.added + ' new and ' + p.sum.updated + ' newer records will be merged in. Saved ' + (p.at || '').slice(0, 10) + '.' + note, 'Restore'))) return;
    await applyRestore(p); bus.refresh(); toast('Restored · ' + (p.sum.added + p.sum.updated) + ' records');
  };
}

async function renderCallHome(root) {
  const cfg = await getCallHome(), last = await lastCalled();
  const row = (w, i) => '<div class="win" data-i="' + i + '"><select class="field" data-k="day" aria-label="Day">' + WD.map((d, k) => '<option value="' + k + '"' + (k === w.day ? ' selected' : '') + '>' + d + '</option>').join('') + '</select>' +
    '<input class="field" type="time" data-k="from" value="' + esc(w.from) + '" aria-label="From"><input class="field" type="time" data-k="to" value="' + esc(w.to) + '" aria-label="To">' +
    '<button class="disc sm" type="button" data-rm="' + i + '" aria-label="Remove window">' + icon('x', 18) + '</button></div>';
  root.innerHTML = head('Call Home', true) +
    '<section class="card"><button class="toggle" type="button" id="chOn" role="switch" aria-checked="' + !!cfg.on + '"><span><b>Remind me</b><small>Shows on Home while a window is open</small></span><i class="sw"></i></button>' +
    '<label class="lbl" for="chLabel">Label</label><input class="field" id="chLabel" value="' + esc(cfg.label) + '">' +
    '<div class="lbl">Weekly windows</div><div id="wins">' + cfg.windows.map(row).join('') + '</div>' +
    '<button class="btn sm wide" type="button" id="chAdd">' + icon('plus', 16) + 'Add window</button>' +
    '<button class="btn primary wide" type="button" id="chSave">Save</button>' +
    '<button class="btn wide" type="button" id="chIcs">' + icon('cal', 18) + 'Add windows to Calendar</button>' +
    '<p class="hint">Last call logged: ' + (last ? esc(last) : 'never') + '. Calendar gives the real alert, since iPhone web apps cannot notify.</p></section>';
  const read = () => ({
    on: $('#chOn', root).getAttribute('aria-checked') === 'true', label: $('#chLabel', root).value.trim() || 'Call home',
    windows: $$('.win', root).map(w => ({ day: +w.querySelector('[data-k=day]').value, from: w.querySelector('[data-k=from]').value || '19:00', to: w.querySelector('[data-k=to]').value || '21:00' })).filter(w => w.to > w.from)
  });
  $('#chOn', root).onclick = e => { const b = e.currentTarget; b.setAttribute('aria-checked', b.getAttribute('aria-checked') !== 'true'); };
  $('#chAdd', root).onclick = () => { $('#wins', root).insertAdjacentHTML('beforeend', row({ day: 5, from: '19:00', to: '21:00' }, $$('.win', root).length)); };
  $('#wins', root).addEventListener('click', e => { const r = e.target.closest('[data-rm]'); if (r) r.closest('.win').remove(); });
  $('#chSave', root).onclick = async () => { const c = read(); await saveCallHome(c); toast(c.on ? 'Saved · ' + (nextWindowLabel(c) || 'no windows') : 'Saved · reminder off'); };
  $('#chIcs', root).onclick = () => { const c = read(); if (!c.windows.length) { toast('Add a window first'); return; } saveFile('call-home.ics', callHomeIcs(c.label, c.windows, today()), 'text/calendar'); };
}

async function renderCats(root) {
  const cats = await getSetting('cats', DEFAULT_CATS);
  root.innerHTML = head('Categories', true) + '<section class="card"><p class="muted">One per line. Used to group tasks.</p><textarea class="field" id="cats" rows="8">' + esc(cats.join('\n')) + '</textarea><button class="btn primary wide" type="button" id="cSave">Save</button></section>';
  $('#cSave', root).onclick = async () => {
    const v = $('#cats', root).value.split('\n').map(s => s.trim()).filter(Boolean);
    await setSetting('cats', v.length ? v : DEFAULT_CATS); toast('Categories saved');
  };
}

function renderInstall(root) {
  const standalone = window.navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  root.innerHTML = head('Install', true) +
    '<section class="card"><p class="muted">' + (standalone ? 'You are running the installed app.' : 'You are in the browser. Install for full-screen, offline use.') + '</p>' +
    '<h2>iPhone (incl. iPhone 7)</h2><ol class="steps"><li>Open the link in <b>Safari</b> (not Chrome).</li><li>Tap <b>Share</b> → <b>Add to Home Screen</b> → Add.</li><li>Open it once while online. After that it works offline.</li><li>Add <b>one</b> icon only. Each icon has its own separate storage.</li></ol>' +
    '<h2>Mac</h2><ol class="steps"><li>Safari → File → <b>Add to Dock</b> (Safari 17+), or Chrome → Install.</li><li>Mac and iPhone do not sync. Move data with Backup → AirDrop → Restore.</li></ol>' +
    '<h2>Updates</h2><p class="muted">After a new version is published (allow about a minute), open the app online. A <b>New version ready · Reload</b> bar appears; tap Reload.</p><p class="muted">Installed version: <b id="appVer">checking…</b></p></section>';
  if (window.caches) caches.keys().then(k => { const v = k.filter(x => x.indexOf('hub-') === 0).sort().pop(); const el = document.getElementById('appVer'); if (el) el.textContent = v || 'not cached yet'; }).catch(() => {});
}

function renderPrivacy(root) {
  root.innerHTML = head('Privacy and limits', true) +
    '<section class="card"><h2>Where your data lives</h2><ul class="steps"><li>Only on this device, in the browser database (IndexedDB). No account, no server, no tracking.</li><li>The app code on GitHub contains no personal data.</li><li>Backups are plain files you control. Treat them as private.</li>' +
    '<li>Vault documents and photos are encrypted with AES-256 using a key protected by your 6-digit PIN. Inside a backup they stay encrypted, but someone with the file and a fast computer could try all million PINs, so keep backups private. Document type and expiry dates are not encrypted (needed for reminders).</li>' +
    '<li>A web app cannot use Face ID or the Secure Enclave. The PIN is the only lock.</li></ul>' +
    '<h2>What iPhone web apps cannot do</h2><ul class="steps"><li>No pop-up notifications while the app is closed, on any iPhone: that needs an online push server and this app is fully offline. The bell shows overdue items and the Call Home window when you open the app. For alerts that ring on time, use <b>Add to Calendar</b> on a task or in Call Home: Apple Calendar then alerts you, even offline.</li><li>No Apple Health data (steps, sleep).</li><li>Safari can clear data if the phone runs very low on storage. Weekly backups protect you.</li></ul>' +
    '<h2>Storage</h2><p class="muted" id="est">Checking…</p>' + (dbOk ? '' : '<p class="late">Storage is blocked in this browser mode. Nothing can be saved.</p>') + '</section>';
  if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then(e => { $('#est', root).textContent = 'Using ' + (e.usage / 1048576).toFixed(1) + ' MB' + (e.quota ? ' of about ' + Math.round(e.quota / 1048576) + ' MB available.' : '.'); }).catch(() => { $('#est', root).textContent = 'Not available in this browser.'; });
  else $('#est', root).textContent = 'Not available in this browser.';
}
