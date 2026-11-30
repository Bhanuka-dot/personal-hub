/* Bottom sheet, confirm dialog, toast with Undo, file save/open. */
import { $, esc, icon } from './util.js';

let lastFocus = null;
export function openSheet(title, html, onMount) {
  lastFocus = document.activeElement;
  const wrap = $('#sheetWrap'), sh = $('#sheet');
  sh.innerHTML = '<div class="grabber"></div><div class="sheet-head"><h2 id="sheetTitle">' + esc(title) + '</h2><button class="disc sm" type="button" data-close aria-label="Close">' + icon('x', 20) + '</button></div><div class="sheet-body">' + html + '</div>';
  wrap.hidden = false;
  document.body.classList.add('locked');
  sh.querySelector('[data-close]').onclick = closeSheet;
  if (onMount) onMount(sh.querySelector('.sheet-body'));   // fresh element each time, so listeners never pile up
  const f = sh.querySelector('[autofocus]'); if (f) setTimeout(() => f.focus(), 60);
  return sh;
}
export function closeSheet() {
  const wrap = $('#sheetWrap'); if (wrap.hidden) return;
  wrap.hidden = true; $('#sheet').innerHTML = '';
  document.body.classList.remove('locked');
  if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {}
}
export const sheetOpen = () => !$('#sheetWrap').hidden;

/* confirm: resolves true/false. danger = red confirm button */
export function confirmBox(title, text, okLabel, danger) {
  return new Promise(res => {
    const wrap = $('#dlgWrap');
    $('#dlg').innerHTML = '<h2>' + esc(title) + '</h2><p>' + esc(text) + '</p><div class="row2"><button class="btn" type="button" data-n>Cancel</button><button class="btn ' + (danger ? 'danger' : 'primary') + '" type="button" data-y>' + esc(okLabel || 'OK') + '</button></div>';
    wrap.hidden = false;
    const done = v => { wrap.hidden = true; res(v); };
    $('#dlg [data-n]').onclick = () => done(false);
    $('#dlg [data-y]').onclick = () => done(true);
    setTimeout(() => $('#dlg [data-y]').focus(), 30);
  });
}

let tt = null;
export function toast(msg, undoLabel, undoFn) {
  const el = $('#toast');
  el.innerHTML = '<span>' + esc(msg) + '</span>' + (undoFn ? '<button type="button">' + esc(undoLabel || 'Undo') + '</button>' : '');
  el.hidden = false;
  if (undoFn) el.querySelector('button').onclick = () => { el.hidden = true; undoFn(); };
  clearTimeout(tt); tt = setTimeout(() => { el.hidden = true; }, undoFn ? 6000 : 3000);
}

export function banner(id, html) {
  let el = document.getElementById(id);
  if (!html) { if (el) el.remove(); return; }
  if (!el) { el = document.createElement('div'); el.id = id; el.className = 'banner'; $('#banners').appendChild(el); }
  el.innerHTML = html;
  return el;
}

/* save a file: iPhone share sheet (Save to Files / AirDrop), otherwise a download */
export async function saveFile(name, text, type) {
  const blob = text instanceof Blob ? text : new Blob([text], { type: type || 'application/json' });
  try {
    const f = new File([blob], name, { type: blob.type });
    if (navigator.canShare && navigator.canShare({ files: [f] }) && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
      await navigator.share({ files: [f] });
      return true;
    }
  } catch (e) { if (e && e.name === 'AbortError') return false; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  return true;
}
export function pickFile(accept) {
  return new Promise(res => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = accept || '';
    i.onchange = () => {
      const f = i.files && i.files[0]; if (!f) return res(null);
      const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => res(null); r.readAsText(f);
    };
    i.click();
  });
}

export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch (e) {
    const a = document.createElement('textarea'); a.value = t; a.setAttribute('readonly', ''); a.style.position = 'fixed'; a.style.opacity = '0';
    document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (x) {} a.remove(); return ok;
  }
}
