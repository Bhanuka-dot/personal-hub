/* Boot, hash router, floating nav, service worker, online/offline badge. */
import { $, $$, icon } from './util.js';
import { openDb, setErrorHandler } from './db.js';
import { toast, banner, closeSheet, sheetOpen } from './ui.js';
import { bus } from './bus.js';
import { renderHome } from '../views/home.js';
import { renderTasks } from '../views/tasks.js';
import { renderSearch } from '../views/search.js';
import { renderMore } from '../views/more.js';
import { captureSheet, editSheet } from '../views/taskui.js';
import { renderVault, closeViewer } from '../views/vault.js';
import { renderLists } from '../views/lists.js';
import { renderTravel } from '../views/travel.js';
import { renderFamily, syncDateTasks } from '../views/family.js';
import { renderNotes, renderGoals } from '../views/notes.js';
import { renderWallet } from '../views/wallet.js';
import { renderBrief } from '../views/brief.js';
import { touch, onLockChange, syncVaultTasks, checkIdle } from './vault.js';

const NAV = [['home', 'Home', 'home'], ['tasks', 'Tasks', 'tasks'], ['capture', 'Capture', 'plus'], ['search', 'Search', 'search'], ['apps', 'Apps', 'grid']];

window.__navMark = a => drawNav(a);
function drawNav(active) {
  $('#nav').innerHTML = NAV.map(([k, l, ic]) => k === 'capture'
    ? '<button class="nav-b cap" type="button" id="navCap" aria-label="Quick capture">' + icon(ic, 26) + '</button>'
    : '<a class="nav-b" href="#/' + k + '" aria-label="' + l + '"' + (k === active ? ' aria-current="page"' : '') + '>' + icon(ic, 24) + '</a>').join('');
  $('#navCap').onclick = () => captureSheet('');
}

let rendering = Promise.resolve();
async function route() {
  const parts = (location.hash || '#/home').slice(2).split('/');
  const page = parts[0] || 'home', sub = parts[1] || '';
  const view = $('#view');
  if (page === 'task' && sub) { history.replaceState(null, '', '#/tasks/today'); drawNav('tasks'); await renderTasks(view, 'today'); editSheet(sub); return; }
  const MODS = { brief: renderBrief, vault: renderVault, lists: renderLists, travel: renderTravel, family: renderFamily, notes: renderNotes, goals: renderGoals, wallet: renderWallet };
  drawNav(page === 'brief' ? 'home' : MODS[page] || page === 'more' ? 'apps' : page);
  view.onclick = null;
  if (MODS[page]) await MODS[page](view, sub); else if (page === 'tasks') await renderTasks(view, sub);
  else if (page === 'search') await renderSearch(view);
  else if (page === 'more') await renderMore(view, sub);
  else await renderHome(view, page === 'apps' ? 1 : 0);
}
function refresh(scrollTop) {
  const y = window.scrollY;
  rendering = rendering.then(route).catch(e => { console.error(e); toast('Something went wrong drawing this screen'); }).then(() => { if (!scrollTop) window.scrollTo(0, y); });
  return rendering;
}
bus.refresh = () => refresh(false);

function onlineBadge() { document.body.classList.toggle('offline', !navigator.onLine); }

async function boot() {
  setErrorHandler(msg => toast(msg));
  const ok = await openDb();
  if (!ok) banner('b-db', '<b>Data can’t be saved here.</b> This browser mode blocks storage (e.g. Private Browsing). Open the app normally.');
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  window.addEventListener('hashchange', () => { closeSheet(); refresh(true); window.scrollTo(0, 0); });
  window.addEventListener('online', onlineBadge); window.addEventListener('offline', onlineBadge); onlineBadge();
  $('#sheetBackdrop').onclick = closeSheet;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });
  /* vault auto-lock: 10 min unused (also checked when the app comes back from the background) */
  ['pointerdown', 'keydown'].forEach(ev => document.addEventListener(ev, touch, true));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { checkIdle(); Promise.all([syncVaultTasks(), syncDateTasks()]).then(() => { if (!sheetOpen()) refresh(false); }).catch(() => {}); } });
  onLockChange(open => { if (!open) { closeViewer(); if (sheetOpen()) closeSheet(); if ((location.hash || '').indexOf('#/vault') === 0) refresh(true); } });
  if (ok) await Promise.all([syncVaultTasks(), syncDateTasks()]).catch(e => console.error(e));
  await refresh(true);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('./sw.js').then(reg => {
      /* look for a new version on start and whenever the app comes back to the screen */
      const check = () => { if (navigator.onLine) reg.update().catch(() => {}); };
      check();
      document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
    }).catch(() => {});
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had) return;
      const b = banner('b-upd', '<b>New version ready.</b> <button class="btn sm primary" type="button">Reload</button>');
      b.querySelector('button').onclick = () => location.reload();
    });
  }
}
boot();
