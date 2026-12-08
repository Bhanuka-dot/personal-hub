/* Wallet screens: Overview, History, Loans, plus add/edit sheets and settings (rates stay editable). */
import { esc, icon, dayLabel, $, $$ } from '../js/util.js';
import { openSheet, closeSheet, toast, confirmBox, saveFile, pickFile } from '../js/ui.js';
import { bus } from '../js/bus.js';
import { registerSource } from '../js/search.js';
import * as W from '../js/wallet.js';
import { changeOf } from '../js/advice.js';

const V = { month: null, touched: false, hist: { type: 'all', q: '' } };
const TABS = [['', 'Overview'], ['history', 'History'], ['loans', 'Loans']];
const badge = (ic, col) => '<span class="sicon" style="color:' + (col || '#c9ccd2') + '">' + icon(ic || 'dots', 20) + '</span>';
const byNewest = (a, b) => a.d === b.d ? (b.ts || 0) - (a.ts || 0) : (a.d < b.d ? 1 : -1);

export async function renderWallet(root, sub) {
  await W.loadWallet();
  if (!V.month || !V.touched) V.month = W.spendPeriod();
  const m = V.month, rec = W.S.salary[m];
  const state = W.isReceived(m) ? '<small class="ok">Received</small>' : rec ? '<small class="wait">Not received yet</small>' : '<small>No salary logged</small>';
  let h = '<header class="top"><a class="disc" href="#/apps" aria-label="Back">' + icon('back', 22) + '</a><div class="top-t"><b class="title" style="font-size:24px">Wallet</b></div><button class="disc" type="button" id="wSet" aria-label="Wallet settings">' + icon('gear', 20) + '</button></header>';
  h += '<div class="mnav"><button class="disc sm" type="button" id="wPrev" aria-label="Previous salary">' + icon('back', 18) + '</button><span>' + esc(W.salaryName(m)) + state + '</span><button class="disc sm" type="button" id="wNext" aria-label="Next salary"' + (m >= W.curMonth() ? ' disabled' : '') + '>' + icon('chev', 18) + '</button></div>';
  h += '<nav class="tabs-x" aria-label="Wallet">' + TABS.map(([k, l]) => '<a href="#/wallet' + (k ? '/' + k : '') + '"' + ((sub || '') === k ? ' aria-current="page"' : '') + '>' + l + '</a>').join('') + '</nav>';
  if (sub === 'history') h += historyHtml(m);
  else if (sub === 'loans') h += loansHtml();
  else h += overviewHtml(m);
  h += '<button class="btn primary wide" type="button" id="wAdd">' + icon('plus', 18) + (sub === 'loans' ? 'Add advance or loan' : 'Add entry') + '</button>';
  root.innerHTML = h;
  $('#wPrev', root).onclick = () => { V.month = W.addMonths(V.month, -1); V.touched = true; bus.refresh(); };
  $('#wNext', root).onclick = () => { V.month = W.addMonths(V.month, 1); V.touched = true; bus.refresh(); };
  $('#wSet', root).onclick = settingsSheet;
  $('#wAdd', root).onclick = () => sub === 'loans' ? loanSheet() : addSheet();
  const hq = $('#hQ', root);
  if (hq) { hq.oninput = () => { V.hist.q = hq.value; const pos = hq.selectionStart; bus.refresh().then(() => { const n = document.getElementById('hQ'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} } }); }; }
  root.onclick = async e => {
    const b = e.target.closest('[data-edit],[data-htype],[data-received],[data-salary],[data-pay],[data-loan],[data-settle],[data-move],[data-keep],[data-addr],[data-goal],[data-acct],[data-acctnew],[data-presets]');
    if (!b) return;
    if (b.dataset.edit) { const en = W.S.entries.find(x => x.id === b.dataset.edit); if (en) openEntry(en); }
    else if (b.dataset.htype) { V.hist.type = b.dataset.htype; bus.refresh(); }
    else if (b.hasAttribute('data-received')) salarySheet(V.month, true);
    else if (b.hasAttribute('data-salary')) salarySheet(V.month, false);
    else if (b.dataset.pay) paySheet(W.S.loans[b.dataset.pay]);
    else if (b.dataset.loan) loanSheet(W.S.loans[b.dataset.loan]);
    else if (b.dataset.settle) { const l = Object.assign({}, W.S.loans[b.dataset.settle], { closed: true, closedOn: W.today() }); await W.putLoan(l); toast('Marked settled'); bus.refresh(); }
    else if (b.hasAttribute('data-move')) { const sf = W.strayFor(V.month); if (sf) { for (const en of sf.list) await W.putEntry(Object.assign({}, en, { pm: sf.target })); V.month = sf.target; V.touched = true; toast('Moved ' + sf.list.length + ' to ' + W.salaryName(sf.target)); bus.refresh(); } }
    else if (b.dataset.keep) { const keep = Object.assign({}, W.S.settings.keep || {}); b.dataset.keep.split(',').forEach(k => { keep[k] = 1; }); await W.putSettings({ keep }); bus.refresh(); }
    else if (b.dataset.addr) openExpense(b.dataset.addr === 'rem' ? null : b.dataset.addr, null, b.dataset.addr === 'rem');
    else if (b.hasAttribute('data-goal')) goalSheet();
    else if (b.dataset.acct) accountSheet(W.S.accounts.find(a => a.id === b.dataset.acct));
    else if (b.hasAttribute('data-acctnew')) accountSheet(null);
    else if (b.hasAttribute('data-presets')) { for (const p of W.ACCOUNT_PRESETS) await W.putAccount({ name: p.name, c: p.c }); toast('3 accounts added. Tap one to type its balance.'); bus.refresh(); }
  };
}

/* ---------- overview ---------- */
function overviewHtml(m) {
  const st = W.monthStats(m), rec = st.rec, M = W.monthOnly(m);
  const base = Math.max(st.salUsd, st.remUsd + st.mvEq);
  const w = v => base > 0 ? Math.max(0, v / base * 100).toFixed(2) : 0;
  const pct = v => st.salUsd > 0 ? Math.round(v / st.salUsd * 100) + '%' : '—';
  const left = Math.max(0, st.leftUsd);
  let h = '';
  const sf = W.strayFor(m);
  if (sf) {
    const names = sf.from.map(W.salaryName).join(' and ');
    h += '<section class="card"><h2>Check this</h2><p class="muted">' + (sf.here ? sf.list.length + ' entr' + (sf.list.length === 1 ? 'y is' : 'ies are') + ' counted under ' + esc(names) + ', which isn’t in yet. ' + esc(W.salaryName(m)) + ' probably paid.' : esc(M) + ' salary isn’t in yet; ' + sf.list.length + ' entr' + (sf.list.length === 1 ? 'y is' : 'ies are') + ' counted here.') + '</p>' +
      '<div class="row2"><button class="btn sm primary" type="button" data-move>' + (sf.here ? 'Move here' : 'Move to ' + esc(W.monthShort(sf.target))) + '</button><button class="btn sm" type="button" data-keep="' + esc(sf.from.join(',')) + '">Keep</button></div></section>';
  }
  h += '<section class="hero static"><p class="eyebrow">Left from ' + esc(M) + ' salary</p><div class="bal2">' +
    '<div class="bal"><span>USD</span><b class="' + (st.usdBal < -0.004 ? 'neg' : '') + '">' + W.money(st.usdBal, 'USD') + '</b><small>of ' + W.money(st.usdIn, 'USD') + ' in</small></div>' +
    '<div class="bal"><span>MVR</span><b class="' + (st.mvrBal < -0.004 ? 'neg' : '') + '"><i>MVR</i>' + W.money(st.mvrBal, 'MVR').replace('MVR ', '') + '</b><small>of ' + W.money(st.mvrIn, 'MVR') + ' in</small></div></div>' +
    '<p class="muted small" style="margin-top:10px">Together ≈ <b>' + W.usdR(st.leftUsd) + '</b> · ' + W.rs(st.leftLkr) + '</p>' +
    (base > 0 ? '<div class="flow"><i style="width:' + w(st.remUsd) + '%;background:' + W.COL.rem + '"></i><i style="width:' + w(st.mvEq) + '%;background:' + W.COL.mv + '"></i><i style="width:' + w(left) + '%;background:#e9eef0"></i></div><div class="legend"><span style="--d:' + W.COL.rem + '">Sent home ' + pct(st.remUsd) + '</span><span style="--d:' + W.COL.mv + '">Maldives ' + pct(st.mvEq) + '</span><span style="--d:#e9eef0">Left ' + pct(left) + '</span></div>'
      : '<p class="muted small">' + (rec.received ? 'Nothing spent from this salary yet.' : 'Mark ' + esc(M) + ' salary received to see where it goes.') + '</p>') + '</section>';
  // advice
  let adv = []; try { adv = W.walletAdvice().slice(0, 3); } catch (e) { console.error(e); }
  if (adv.length) h += '<section class="card advice"><h2>Advice</h2>' + adv.map(a => '<div class="adv ' + (a.tone || 'info') + '"><b>' + esc(a.title) + '</b><small>' + esc(a.text) + '</small></div>').join('') + '</section>';
  // income
  h += '<section class="card"><h2>' + esc(M) + ' income<button class="more" type="button" data-salary>Edit</button></h2>' + (!rec.received
    ? '<p class="muted">' + esc(M) + ' salary isn’t in yet.' + (W.latestReceived(m) ? ' New spending is paid from ' + esc(W.salaryName(W.latestReceived(m))) + '.' : '') + '</p>' + (rec.saved ? '<div class="fld"><span class="fl">Expected</span><span class="fv">' + W.money(rec.base + rec.su, 'USD') + (rec.sm ? ' + ' + W.money(rec.sm, 'MVR') : '') + '</span></div>' : '') + '<button class="btn primary wide" type="button" data-received>Mark ' + esc(M) + ' salary received</button>'
    : '<div class="fld"><span class="fl">Base</span><span class="fv">' + W.money(rec.base, 'USD') + '</span></div>' + (rec.su || rec.sm ? '<div class="fld"><span class="fl">Service charge</span><span class="fv">' + W.money(rec.su, 'USD') + ' + ' + W.money(rec.sm, 'MVR') + '</span></div>' : '') +
      '<div class="fld"><span class="fl">Total</span><span class="fv"><b>' + W.money(st.usdIn, 'USD') + (st.mvrIn ? ' + ' + W.money(st.mvrIn, 'MVR') : '') + '</b><br><small class="muted">≈ ' + W.usdR(st.salUsd) + ' · ' + W.rs(st.sal) + '</small></span></div>') + '</section>';
  // maldives
  const mv = Object.keys(st.mvCat).map(k => [k, st.mvCat[k]]).sort((a, b) => b[1].eq - a[1].eq), mvMax = mv.length ? mv[0][1].eq : 1;
  const mvAmt = c => c.mvr > 0 && c.usd > 0 ? W.money(c.mvr, 'MVR') + '<small>+ ' + W.money(c.usd, 'USD') + '</small>' : c.usd > 0 ? W.money(c.usd, 'USD') : W.money(c.mvr, 'MVR');
  h += '<section class="card"><h2>Maldives spending<span class="count">' + (st.mvMvr > 0 && st.mvUsd > 0 ? W.money(st.mvMvr, 'MVR') + ' + ' + W.money(st.mvUsd, 'USD') : st.mvUsd > 0 ? W.money(st.mvUsd, 'USD') : W.money(st.mvMvr, 'MVR')) + '</span></h2>' +
    (mv.length ? mv.map(([k, c]) => { const cat = W.catFor('mv', k); return '<div class="crow">' + badge(cat.icon, W.COL.mv) + '<span><b>' + esc(cat.name) + '</b><span class="cbar"><i style="width:' + Math.max(3, c.eq / mvMax * 100).toFixed(1) + '%;background:' + W.COL.mv + '"></i></span></span><span class="amt">' + mvAmt(c) + '</span></div>'; }).join('') : '<p class="empty">Nothing spent in the Maldives yet.</p>') +
    '<button class="btn sm wide" type="button" data-addr="mv">' + icon('plus', 16) + 'Maldives expense</button></section>';
  // sent home
  const rems = st.rems.slice().sort(byNewest);
  h += '<section class="card"><h2>Sent to Sri Lanka<span class="count">' + W.rs(st.remLkr) + '</span></h2>' + (rems.length ? rems.slice(0, 4).map(txRow).join('') : '<p class="empty">No transfers this salary.</p>') +
    '<button class="btn sm wide" type="button" data-addr="rem">' + icon('send', 16) + 'Log a transfer</button></section>';
  // sri lanka
  const lk = Object.keys(st.lkCat).map(k => [k, st.lkCat[k]]).sort((a, b) => b[1] - a[1]), lkMax = lk.length ? lk[0][1] : 1;
  h += '<section class="card"><h2>Sri Lanka spending<span class="count">' + W.rs(st.lkSpent) + '</span></h2>' +
    (lk.length ? lk.map(([k, v]) => { const cat = W.catFor('lk', k); const subs = k === 'family' ? Object.keys(st.lkSub).map(s => W.SUBS[s] + ' ' + W.rs(st.lkSub[s])).join(' · ') : ''; return '<div class="crow">' + badge(cat.icon, W.COL.lk) + '<span><b>' + esc(cat.name) + '</b>' + (subs ? '<small>' + esc(subs) + '</small>' : '') + '<span class="cbar"><i style="width:' + Math.max(3, v / lkMax * 100).toFixed(1) + '%;background:' + W.COL.lk + '"></i></span></span><span class="amt">' + W.rs(v) + '</span></div>'; }).join('') : '<p class="empty">No Sri Lanka spending logged.</p>') +
    '<div class="fld"><span class="fl">Left at home</span><span class="fv' + (st.lkBal < -0.5 ? ' late' : '') + '">' + W.rs(st.lkBal) + '</span></div>' +
    '<button class="btn sm wide" type="button" data-addr="lk">' + icon('plus', 16) + 'Sri Lanka expense</button></section>';
  // savings
  const saved = W.savedAllTime(), goal = +W.S.settings.goal || 0;
  h += '<section class="card"><h2>Savings<button class="more" type="button" data-goal>' + (goal ? 'Edit goal' : 'Set goal') + '</button></h2><p class="note-title" style="font-size:24px;color:' + W.COL.save + '">' + W.rs(saved) + '</p><p class="muted">' + (goal ? Math.round(Math.min(1, saved / goal) * 100) + '% of ' + W.rs(goal) + ' goal' : 'Saved so far. Sri Lanka entries in Savings add here.') + (st.lkSaved > 0 ? ' · +' + W.rs(st.lkSaved) + ' this salary' : '') + '</p>' +
    (goal ? '<span class="bar"><i style="width:' + Math.min(100, saved / goal * 100).toFixed(1) + '%;background:' + W.COL.save + '"></i></span>' : '') + '</section>';
  h += accountsHtml();
  const lt = W.loanTotals();
  if (lt.owe > 0 || lt.owed > 0) h += '<a class="strip" href="#/wallet/loans"><span class="sicon">' + icon('repeat', 20) + '</span><div><b>Loans · ' + lt.open + ' open</b><small>You owe ' + W.rs(lt.owe) + (lt.owed ? ' · owed to you ' + W.rs(lt.owed) : '') + '</small></div>' + icon('chev', 18) + '</a>';
  return h;
}

/* ---------- accounts (light: type the balance now and then) ---------- */
const ago = d => { if (!d) return 'not checked yet'; const n = Math.round((new Date(W.today()) - new Date(d)) / 864e5); return n <= 0 ? 'checked today' : 'checked ' + n + ' d ago'; };
function accountsHtml() {
  const list = W.accountsOpen();
  if (!list.length) return '<section class="card"><h2>Accounts</h2><p class="muted">Where your money sits. Type each balance once a month from the bank app. Spending entries stay as they are.</p>' +
    '<div class="row2"><button class="btn sm primary" type="button" data-presets>Add Cash · Maldives bank · Sri Lanka bank</button><button class="btn sm" type="button" data-acctnew>Other</button></div></section>';
  const tot = W.totalOfAccounts();
  return '<section class="card"><h2>Accounts<span class="count">≈ ' + W.usdR(tot.usd) + '</span><button class="more" type="button" data-acctnew>Add</button></h2>' +
    list.map(a => { const ch = changeOf(a); return '<button class="fld acct" type="button" data-acct="' + esc(a.id) + '"><span class="fl"><b>' + esc(a.name) + '</b><br><small class="muted">' + esc(ago(a.on)) + '</small></span><span class="fv">' + (a.on ? '<b>' + W.money(+a.bal || 0, a.c) + '</b>' : '<span class="muted">Set balance</span>') + (ch ? '<br><small class="' + (ch < 0 ? 'late' : 'ok') + '">' + (ch > 0 ? '+' : '−') + W.money(Math.abs(ch), a.c) + '</small>' : '') + '</span></button>'; }).join('') +
    '<p class="muted small">Together ≈ ' + W.rs(tot.lkr) + '</p></section>';
}
function accountSheet(a) {
  const isNew = !a; a = a || { name: '', c: 'MVR' };
  let c = a.c;
  openSheet(isNew ? 'New account' : a.name, '<label class="lbl" for="acName">Name</label><input class="field" id="acName" autocomplete="off" placeholder="e.g. Cash, BML, Sampath" value="' + esc(a.name) + '">' +
    '<div class="lbl">Currency</div><div class="seg" id="acCur" role="group" aria-label="Currency">' + ['MVR', 'USD', 'LKR'].map(k => '<button type="button" data-v="' + k + '" aria-pressed="' + (k === c) + '">' + k + '</button>').join('') + '</div>' +
    '<label class="lbl" for="acBal">Balance now</label><div class="money-in"><span id="acSym">' + W.SYM[c] + '</span><input id="acBal" inputmode="decimal" autocomplete="off" placeholder="' + (a.on ? esc(trimNum(a.bal)) : '0') + '"></div>' +
    '<p class="hint">' + (a.on ? 'Last: ' + W.money(+a.bal || 0, a.c) + ' · ' + esc(ago(a.on)) : 'Copy it from the bank app or count the cash.') + '</p>' +
    ((a.hist || []).length ? '<div class="lbl">Earlier checks</div>' + a.hist.slice(0, 4).map(x => '<div class="fld"><span class="fl">' + esc(dayLabel(x.d)) + '</span><span class="fv">' + W.money(+x.bal || 0, a.c) + '</span></div>').join('') : '') +
    '<div class="row2 stick">' + (isNew ? '<button class="btn" type="button" data-cancel>Cancel</button>' : '<button class="btn danger" type="button" id="acDel">Remove</button>') + '<button class="btn primary" type="button" id="acSave">Save</button></div>', sh => {
    sh.addEventListener('click', async ev => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.closest('#acCur')) { c = b.dataset.v; $$('#acCur button', sh).forEach(x => x.setAttribute('aria-pressed', x.dataset.v === c)); $('#acSym', sh).textContent = W.SYM[c]; }
      else if (b.hasAttribute('data-cancel')) closeSheet();
      else if (b.id === 'acDel') { if (await confirmBox('Remove ' + a.name + '?', 'Only the account goes. Wallet entries stay.', 'Remove', true)) { await W.deleteAccount(a.id); closeSheet(); bus.refresh(); } }
      else if (b.id === 'acSave') {
        const name = $('#acName', sh).value.trim().slice(0, 40); if (!name) { $('#acName', sh).focus(); return; }
        const raw = $('#acBal', sh).value.trim(), bal = W.parseAmt(raw);
        let x = Object.assign({}, a, { name, c });
        if (raw !== '' && isFinite(bal)) x = await W.setAccountBalance(x, bal); else x = await W.putAccount(x);
        closeSheet(); bus.refresh(); toast(raw !== '' ? name + ' · ' + W.money(x.bal, c) : 'Saved');
      }
    });
  });
}

function txRow(e) {
  const kd = W.kindOf(e), c = W.catOfEntry(e);
  let title, sub, amt, col;
  if (kd === 'rem') { title = e.n || 'Sent to Sri Lanka'; sub = (W.VIA[e.via] || 'Transfer') + (W.taggedSend(e) ? ' · ' + W.catFor('lk', e.k).name : ''); amt = W.money(+e.a, e.c) + (e.c !== 'LKR' ? '<small>→ ' + W.rs(W.lkrOf(e)) + '</small>' : ''); col = W.COL.rem; }
  else if (kd === 'mv') { title = e.n || c.name; sub = c.name + (e.loan && W.S.loans[e.loan] ? ' · ' + W.loanName(W.S.loans[e.loan]) : '') + ' · Maldives'; amt = '−' + W.money(+e.a, e.c); col = W.COL.mv; }
  else if (kd === 'lk') { const ck = W.canon('lk', e.k); title = e.n || c.name; sub = c.name + (ck === 'family' ? ' · ' + (W.SUBS[e.sub] || W.SUBS.general) : '') + ' · Sri Lanka'; amt = (ck === 'savings' ? '+' : '−') + W.rs(W.lkrOf(e)); col = ck === 'savings' ? W.COL.save : W.COL.lk; }
  else { title = e.n || c.name; sub = 'Income (older entry)'; amt = '+' + W.money(+e.a, e.c); col = W.COL.save; }
  return '<button class="crow tx" type="button" data-edit="' + esc(e.id) + '">' + badge(c.icon, col) + '<span><b>' + esc(title) + '</b><small>' + esc(sub) + ' · ' + esc(dayLabel(e.d)) + '</small></span><span class="amt">' + amt + '</span></button>';
}

/* ---------- history ---------- */
function historyHtml(m) {
  const h = V.hist, q = h.q.trim().toLowerCase();
  const es = W.periodEntries(m).filter(e => {
    const kd = W.kindOf(e);
    if (h.type === 'mv' && kd !== 'mv') return false;
    if (h.type === 'lk' && !(kd === 'lk' || W.taggedSend(e))) return false;
    if (h.type === 'rem' && kd !== 'rem') return false;
    return !q || (e.n || '').toLowerCase().indexOf(q) >= 0 || W.catOfEntry(e).name.toLowerCase().indexOf(q) >= 0;
  }).sort(byNewest);
  let out = '<div class="seg" role="group" aria-label="Show">' + [['all', 'All'], ['mv', 'Maldives'], ['lk', 'Sri Lanka'], ['rem', 'Sent']].map(([k, l]) => '<button type="button" data-htype="' + k + '" aria-pressed="' + (h.type === k) + '">' + l + '</button>').join('') + '</div>' +
    '<input class="field" type="search" id="hQ" placeholder="Search notes or categories" value="' + esc(h.q) + '" aria-label="Search entries" style="margin-top:10px">';
  if (!es.length) return out + '<section class="card"><p class="empty">' + (W.periodEntries(m).length ? 'No entries match.' : 'Nothing paid from ' + esc(W.salaryName(m)) + ' yet.') + '</p></section>';
  const groups = {}; es.forEach(e => { (groups[e.d] = groups[e.d] || []).push(e); });
  return out + '<section class="card"><h2>' + es.length + ' entr' + (es.length === 1 ? 'y' : 'ies') + '</h2>' + Object.keys(groups).map(d => '<h3 class="day">' + esc(dayLabel(d)) + '</h3>' + groups[d].map(txRow).join('')).join('') + '</section>';
}

/* ---------- loans ---------- */
function loansHtml() {
  const ls = W.loansList(), lt = W.loanTotals();
  const open = ls.filter(l => !l.closed && W.remOf(l) > 0).sort((a, b) => a.d < b.d ? 1 : -1), done = ls.filter(l => l.closed || W.remOf(l) <= 0);
  const card = l => {
    const k = W.LOAN_KINDS[l.kind] || W.LOAN_KINDS.borrowed, rem = W.remOf(l), paid = W.paidOf(l);
    return '<section class="card"><h2>' + esc(k.name) + ' · ' + (l.c === 'LKR' ? 'Sri Lanka' : 'Maldives') + '</h2><div class="fld"><span class="fv"><b>' + esc(l.party || k.name) + '</b><br><small class="muted">' + esc(dayLabel(l.d)) + ' · ' + W.money(+l.a, l.c) + ' total · ' + W.money(paid, l.c) + ' paid' + (l.n ? ' · ' + esc(l.n) : '') + '</small></span><span class="amt"><b>' + W.money(rem, l.c) + '</b><br><small class="muted">' + (k.owe ? 'you owe' : 'owed to you') + '</small></span></div>' +
      '<span class="bar"><i style="width:' + Math.min(100, +l.a ? paid / +l.a * 100 : 0).toFixed(1) + '%"></i></span>' +
      '<div class="row3">' + (!l.closed && rem > 0 ? '<button class="btn sm" type="button" data-pay="' + esc(l.id) + '">Payment</button>' : '') + '<button class="btn sm" type="button" data-loan="' + esc(l.id) + '">Edit</button>' + (!l.closed && rem > 0 ? '<button class="btn sm" type="button" data-settle="' + esc(l.id) + '">Settled</button>' : '') + '</div></section>';
  };
  return '<div class="stats"><div class="stat"><span class="slbl">You owe</span><b>' + W.rs(lt.owe) + '</b></div><div class="stat light"><span class="slbl">Owed to you</span><b>' + W.rs(lt.owed) + '</b></div></div>' +
    '<p class="hint">USD and MVR loans shown at today’s rate. A Maldives "Loans / Advances" or Sri Lanka "Loan Payments" expense pays down the loan you pick.</p>' +
    (open.length ? open.map(card).join('') : '<section class="card"><p class="empty">No open advances or loans.</p></section>') +
    (done.length ? '<details class="card"><summary class="muted">Settled (' + done.length + ')</summary>' + done.map(card).join('') + '</details>' : '');
}

/* ---------- sheets: add / edit entries (keypad) ---------- */
const KEYPAD = '<div class="keypad">' + ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'].map(k => '<button type="button" class="key" data-key="' + k + '" aria-label="' + (k === 'del' ? 'Delete digit' : k) + '">' + (k === 'del' ? icon('back', 22) : k) + '</button>').join('') + '</div>';
function typeKey(s, ch) {
  if (ch === 'del') return s.slice(0, -1);
  if (ch === '.') return s.indexOf('.') >= 0 ? s : (s || '0') + '.';
  if (s === '0') s = '';
  const p = s.split('.');
  if (p.length > 1 && p[1].length >= 2) return s;
  if (p.length === 1 && p[0].length >= 9) return s;
  return s + ch;
}
const trimNum = a => String(W.r2(+a));
function paintAmount(sh, amt, c) {
  $('#aSym', sh).textContent = W.SYM[c];
  const v = $('#aVal', sh);
  if (!amt) { v.textContent = '0'; v.classList.add('ph'); }
  else { const p = amt.split('.'); v.textContent = (+p[0] || 0).toLocaleString('en-US') + (p.length > 1 ? '.' + p[1] : ''); v.classList.remove('ph'); }
}
function paintPm(sh, st, existing) {
  const def = W.addPeriodFor(V.month || W.spendPeriod()), cur = st.pm || def, opts = W.periodChoices(def, existing ? W.periodOf(existing) : null);
  const seg = $('#aPm', sh); seg.hidden = opts.length < 2;
  seg.innerHTML = opts.map(m => '<button type="button" data-pm="' + m + '" aria-pressed="' + (m === cur) + '">' + esc(W.monthShort(m)) + ' salary</button>').join('');
  $('#aPmNote', sh).textContent = W.isReceived(cur) ? 'Counts against ' + W.salaryName(cur) + '.' : W.salaryName(cur) + ' isn’t in yet. This will count against it.';
}
const pmOf = st => st.pm || W.addPeriodFor(V.month || W.spendPeriod());
const dateRow = d => '<div class="row3"><button class="btn sm" type="button" data-day="0">Today</button><button class="btn sm" type="button" data-day="1">Yesterday</button><input class="field" type="date" id="aDate" value="' + esc(d) + '" max="' + W.today() + '" aria-label="Date"></div>';

function addSheet() {
  openSheet('Add an entry', '<p class="muted">Where did the money move?</p>' +
    '<button class="pick row" type="button" data-r="mv">' + badge('wallet', W.COL.mv) + '<span><b>Maldives</b><small>Spent in MVR or USD</small></span>' + icon('chev', 18) + '</button>' +
    '<button class="pick row" type="button" data-r="lk">' + badge('home', W.COL.lk) + '<span><b>Sri Lanka</b><small>Spent or saved in LKR</small></span>' + icon('chev', 18) + '</button>' +
    '<button class="pick row" type="button" data-r="rem">' + badge('send', W.COL.rem) + '<span><b>Send to Sri Lanka</b><small>USD sent → LKR received</small></span>' + icon('chev', 18) + '</button>', sh => {
    $$('[data-r]', sh).forEach(b => b.onclick = () => { closeSheet(); if (b.dataset.r === 'rem') openExpense(null, null, true); else openExpense(b.dataset.r); });
  });
}
function openEntry(e) {
  const kd = W.kindOf(e);
  if (kd === 'rem') return openExpense(null, e, true);
  if (kd === 'inc') { confirmBox('Older income entry', 'Logged before salary tracking; it doesn’t count in balances. Delete it?', 'Delete', true).then(async ok => { if (ok) { await W.deleteEntry(e.id); bus.refresh(); } }); return; }
  return openExpense(kd, e);
}

function openExpense(region, existing, isRemit) {
  const isEdit = !!existing, lk = region === 'lk';
  const st = { amt: '', c: isRemit ? 'USD' : lk ? 'LKR' : 'MVR', k: '', sub: 'general', loan: existing ? existing.loan || '' : '', loanTouched: !!existing, pm: existing ? W.periodOf(existing) : null, via: 'Bank', custom: false };
  if (existing) {
    st.k = existing.k ? W.canon(region || 'lk', existing.k) : ''; st.sub = W.SUBS[existing.sub] ? existing.sub : 'general'; st.via = existing.via || 'Bank';
    if (lk) st.amt = trimNum(existing.c === 'LKR' ? existing.a : W.lkrOf(existing)); else { st.c = existing.c || st.c; st.amt = trimNum(existing.a); }
    st.custom = isRemit;
  }
  const title = isRemit ? (isEdit ? 'Edit transfer' : 'Send to Sri Lanka') : (isEdit ? 'Edit ' : 'New ') + W.REGION[region].name + ' ' + (lk && st.k === 'savings' ? 'saving' : 'expense');
  const html = '<div class="amt-row"><div class="amt-show"><span class="sym" id="aSym"></span><span class="val" id="aVal"></span></div>' +
    (!lk && !isRemit ? '<div class="seg" id="aCur" role="group" aria-label="Currency"><button type="button" data-v="MVR">MVR</button><button type="button" data-v="USD">USD</button></div>' : '') + '</div>' +
    '<p class="hint" id="aConv"></p><div class="lbl">Paid from</div><div class="seg" id="aPm" role="group" aria-label="Paid from which salary"></div><p class="hint" id="aPmNote"></p>' +
    (isRemit ? '<label class="lbl" for="rLkr">LKR received in Sri Lanka</label><input class="field" id="rLkr" inputmode="decimal" placeholder="0" value="' + (isEdit ? esc(Math.round(W.lkrOf(existing))) : '') + '">' +
      '<div class="seg" id="aVia" role="group" aria-label="How was it sent" style="margin-top:10px"><button type="button" data-v="Bank">Bank transfer</button><button type="button" data-v="App">Online app</button></div>'
      : '<div class="lbl">' + esc(W.REGION[region].name) + ' category</div><div class="chips" id="aCats"></div>' +
        '<div id="aSubWrap" hidden><div class="lbl">Who is it for</div><div class="seg" id="aSub">' + Object.keys(W.SUBS).map(k => '<button type="button" data-v="' + k + '">' + esc(W.SUBS[k]) + '</button>').join('') + '</div></div>' +
        '<div id="aLoanWrap" hidden><div class="lbl">Pays down which loan</div><div class="chips" id="aLoans"></div></div>') +
    '<input class="field" id="aNote" placeholder="Note (optional)" autocomplete="off" value="' + (existing ? esc(existing.n || '') : '') + '" style="margin-top:12px" aria-label="Note">' +
    dateRow(existing ? existing.d : W.today()) + KEYPAD +
    '<div class="row2 stick">' + (isEdit ? '<button class="btn danger" type="button" id="aDel">Delete</button>' : '<button class="btn" type="button" data-cancel>Cancel</button>') + '<button class="btn primary" type="button" id="aSave" disabled>Enter an amount</button></div>';
  openSheet(title, html, sh => {
    const amount = () => W.parseAmt(st.amt);
    const lkrIn = $('#rLkr', sh);
    const received = () => st.c === 'LKR' ? amount() : W.parseAmt(lkrIn.value);
    const rate = () => lk ? 1 : (isEdit && existing.c === st.c ? (+existing.r || W.rateNow(st.c)) : W.rateNow(st.c));
    const paintLoans = () => {
      const wrap = $('#aLoanWrap', sh); if (!wrap) return;
      wrap.hidden = st.k !== 'loans'; if (st.k !== 'loans') return;
      const list = W.payableLoans(st.c, existing && existing.loan);
      if (st.loan && !list.some(l => l.id === st.loan)) st.loan = '';
      if (!st.loanTouched && !st.loan && list.length === 1) st.loan = list[0].id;
      $('#aLoans', sh).innerHTML = list.length ? list.map(l => '<button type="button" class="chip tog" data-loanpick="' + esc(l.id) + '" aria-pressed="' + (st.loan === l.id) + '">' + esc(W.loanName(l)) + ' · ' + W.money(W.remOf(l), l.c) + ' left</button>').join('') + '<button type="button" class="chip tog" data-loanpick="" aria-pressed="' + !st.loan + '">Not linked</button>' : '<span class="hint">No open ' + st.c + ' loans. Add one in Loans.</span>';
    };
    const paintAmt = () => {
      paintAmount(sh, st.amt, st.c);
      const a = amount(), btn = $('#aSave', sh);
      if (isRemit) {
        if (!st.custom && st.c !== 'LKR') lkrIn.value = a > 0 ? String(Math.round(a * W.rateNow(st.c))) : '';
        const got = received();
        $('#aConv', sh).textContent = a > 0 && got > 0 ? 'Rate 1 ' + st.c + ' = ' + (got / a).toLocaleString('en-US', { maximumFractionDigits: 2 }) + ' LKR' + (st.custom ? '' : ' (from settings). Change the LKR amount to what arrived.') : 'Settings rate: 1 USD = ' + W.usdRate() + ' LKR';
        if (!(a > 0)) { btn.disabled = true; btn.textContent = 'Enter an amount'; } else if (!(got > 0)) { btn.disabled = true; btn.textContent = 'Enter LKR received'; } else { btn.disabled = false; btn.textContent = 'Save · ' + W.money(a, st.c) + ' → ' + W.rs(got); }
        $$('#aVia button', sh).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st.via));
        return;
      }
      $('#aConv', sh).textContent = lk ? 'Sri Lankan rupees. Comes out of the money sent home.' : st.c === 'USD' ? 'Comes out of your USD balance' + (a > 0 ? ' · ≈ ' + W.money(a * W.umRate(), 'MVR') : '') : 'Comes out of your MVR balance' + (a > 0 ? ' · ≈ ' + W.money(a / W.umRate(), 'USD') : '');
      if (!(a > 0)) { btn.disabled = true; btn.textContent = 'Enter an amount'; } else if (!st.k) { btn.disabled = true; btn.textContent = 'Pick a category'; } else { btn.disabled = false; btn.textContent = 'Save · ' + W.money(a, st.c); }
    };
    const paint = () => {
      $$('#aCur button', sh).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st.c));
      if (!isRemit) {
        const list = W.catsOf(region).slice(); if (st.k && !list.some(c => c.k === st.k)) list.push(W.catFor(region, st.k));
        $('#aCats', sh).innerHTML = list.map(c => '<button type="button" class="chip tog" data-k="' + esc(c.k) + '" aria-pressed="' + (st.k === c.k) + '">' + icon(c.icon || 'dots', 16) + esc(c.name) + '</button>').join('');
        $('#aSubWrap', sh).hidden = !(lk && st.k === 'family');
        $$('#aSub button', sh).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st.sub));
        paintLoans();
      }
      paintPm(sh, st, existing); paintAmt();
    };
    const save = async () => {
      const a = amount(); if (!(a > 0)) return;
      const d = $('#aDate', sh).value || W.today();
      let entry;
      if (isRemit) { const got = received(); if (!(got > 0)) return; entry = { t: 'send', a: W.r2(a), c: st.c, r: st.c === 'LKR' ? 1 : got / a, k: isEdit ? (existing.k || '') : '', via: st.via }; }
      else { if (!st.k) return; entry = { t: region, a: W.r2(a), c: st.c, r: +rate(), k: st.k, via: null }; if (lk && st.k === 'family') entry.sub = st.sub; entry.loan = st.k === 'loans' && st.loan ? st.loan : ''; }
      Object.assign(entry, { n: $('#aNote', sh).value.trim().slice(0, 140), d, ts: isEdit ? (existing.ts || Date.now()) : Date.now(), pm: pmOf(st) });
      if (isEdit) entry.id = existing.id;
      const saved = await W.putEntry(entry);
      if (isEdit && existing.loan && existing.loan !== entry.loan) await W.linkPayment(existing.loan, existing.id, 0);
      if (entry.loan) await W.linkPayment(entry.loan, saved.id, a, d);
      closeSheet();
      if (entry.pm !== V.month) { V.month = entry.pm; V.touched = true; }
      bus.refresh();
      toast(isEdit ? 'Saved' : W.money(a, st.c) + ' · from ' + W.monthShort(entry.pm) + ' salary', isEdit ? null : 'Undo', isEdit ? null : async () => { await W.deleteEntry(saved.id); if (entry.loan) await W.linkPayment(entry.loan, saved.id, 0); bus.refresh(); });
    };
    sh.addEventListener('click', ev => {
      const b = ev.target.closest('button'); if (!b) return;
      if (b.closest('#aCur')) { st.c = b.dataset.v; paint(); }
      else if (b.closest('#aSub')) { st.sub = b.dataset.v; paint(); }
      else if (b.closest('#aVia')) { st.via = b.dataset.v; paintAmt(); }
      else if (b.dataset.pm) { st.pm = b.dataset.pm; paintPm(sh, st, existing); }
      else if (b.dataset.loanpick !== undefined) { st.loan = b.dataset.loanpick; st.loanTouched = true; paintLoans(); }
      else if (b.dataset.k !== undefined) { st.k = b.dataset.k; paint(); }
      else if (b.dataset.key) { st.amt = typeKey(st.amt, b.dataset.key); paintAmt(); }
      else if (b.dataset.day) { const dt = new Date(Date.now() - (+b.dataset.day) * 864e5); $('#aDate', sh).value = W.ymd(dt); }
      else if (b.id === 'aSave') save();
      else if (b.hasAttribute('data-cancel')) closeSheet();
      else if (b.id === 'aDel') confirmBox('Delete this entry?', W.money(+existing.a, existing.c), 'Delete', true).then(async ok => {
        if (!ok) return; await W.deleteEntry(existing.id); if (existing.loan) await W.linkPayment(existing.loan, existing.id, 0); closeSheet(); bus.refresh();
        toast('Deleted', 'Undo', async () => { await W.restoreEntry(existing); if (existing.loan) await W.linkPayment(existing.loan, existing.id, +existing.a, existing.d); bus.refresh(); });
      });
    });
    if (lkrIn) lkrIn.addEventListener('input', () => { st.custom = lkrIn.value.trim() !== ''; paintAmt(); });
    paint();
  });
}

/* ---------- salary ---------- */
function salarySheet(m, markReceived) {
  const rec = W.salaryRec(m), M = W.monthOnly(m), base0 = rec.saved ? rec.base : rec.carry, sc0 = rec.sc > 0 ? rec.sc : rec.su > 0 ? rec.su * 2 : 0;
  let rcv = markReceived ? true : rec.saved ? rec.received : true;
  const num = (id, label, v, sym) => '<label class="lbl" for="' + id + '">' + label + '</label><div class="money-in"><span>' + sym + '</span><input id="' + id + '" inputmode="decimal" autocomplete="off" placeholder="0" value="' + (v ? esc(trimNum(v)) : '') + '"></div>';
  openSheet(M + ' salary', '<button class="toggle" type="button" id="sRcv" role="switch" aria-checked="' + rcv + '"><span><b>Salary received</b><small id="sRcvN"></small></span><i class="sw"></i></button>' +
    num('sBase', 'Base salary (USD)', base0, '$') + num('sSc', 'Service charge total (USD)', sc0, '$') +
    '<p class="hint">Splits 50 / 50 at 1 USD = ' + W.umRate() + ' MVR. Change a half if the payslip differs.</p>' + num('sSu', 'USD half', rec.su, '$') + num('sSm', 'MVR half', rec.sm, 'MVR') +
    '<p class="muted" id="sTot"></p><div class="row2 stick"><button class="btn" type="button" data-cancel>Cancel</button><button class="btn primary" type="button" id="sSave">Save</button></div>', sh => {
    const val = id => { const v = W.parseAmt($(id, sh).value); return isFinite(v) && v > 0 ? v : 0; };
    const paint = () => { const r = { base: val('#sBase'), su: val('#sSu'), sm: val('#sSm') }; $('#sTot', sh).textContent = 'Total ≈ ' + W.usdR(W.salUSD(r)) + ' · ' + W.money(r.base + r.su, 'USD') + (r.sm ? ' + ' + W.money(r.sm, 'MVR') : ''); $('#sRcv', sh).setAttribute('aria-checked', rcv); $('#sRcvN', sh).textContent = rcv ? 'Counts in your balances.' : 'Not counted yet.'; };
    $('#sSc', sh).addEventListener('input', () => { const t = val('#sSc'); $('#sSu', sh).value = t ? trimNum(t / 2) : ''; $('#sSm', sh).value = t ? trimNum(t / 2 * W.umRate()) : ''; paint(); });
    sh.addEventListener('input', paint);
    $('#sRcv', sh).onclick = () => { rcv = !rcv; paint(); };
    sh.querySelector('[data-cancel]').onclick = closeSheet;
    $('#sSave', sh).onclick = async () => {
      await W.putSalary(m, { base: W.r2(val('#sBase')), su: W.r2(val('#sSu')), sm: W.r2(val('#sSm')), sc: W.r2(val('#sSc')), um: W.umRate(), rcv, ts: Date.now() });
      if (rcv && !V.touched) V.month = W.spendPeriod();
      closeSheet(); toast(rcv ? M + ' salary received' : M + ' salary saved as not received'); bus.refresh();
    };
    paint();
  });
}

/* ---------- loans ---------- */
function loanSheet(l) {
  const st = { kind: l ? l.kind : 'advance', c: l ? l.c : 'USD' };
  openSheet(l ? 'Edit advance or loan' : 'Add advance or loan', '<form id="lF" novalidate><div class="seg" id="lKind">' + Object.keys(W.LOAN_KINDS).map(k => '<button type="button" data-v="' + k + '">' + W.LOAN_KINDS[k].name + '</button>').join('') + '</div>' +
    '<label class="lbl" for="lParty">From / to</label><input class="field" id="lParty" value="' + (l ? esc(l.party || '') : '') + '">' +
    '<div class="grid2"><div><label class="lbl" for="lAmt">Amount</label><input class="field" id="lAmt" inputmode="decimal" value="' + (l ? esc(l.a) : '') + '"></div><div><label class="lbl" for="lP0">Paid before</label><input class="field" id="lP0" inputmode="decimal" value="' + (l && +l.p0 ? esc(l.p0) : '') + '"></div></div>' +
    '<div class="seg" id="lCur" style="margin-top:10px"><button type="button" data-v="LKR">LKR</button><button type="button" data-v="MVR">MVR</button><button type="button" data-v="USD">USD</button></div>' +
    '<label class="lbl" for="lNote">Note</label><input class="field" id="lNote" value="' + (l ? esc(l.n || '') : '') + '"><label class="lbl" for="lDate">Date</label><input class="field" type="date" id="lDate" value="' + (l ? esc(l.d) : W.today()) + '">' +
    '<div class="row2 stick">' + (l ? '<button class="btn danger" type="button" id="lDel">Delete</button>' : '<button class="btn" type="button" data-cancel>Cancel</button>') + '<button class="btn primary" type="submit">Save</button></div></form>', sh => {
    const paint = () => { $$('#lKind button', sh).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st.kind)); $$('#lCur button', sh).forEach(b => b.setAttribute('aria-pressed', b.dataset.v === st.c)); };
    sh.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; if (b.closest('#lKind')) { st.kind = b.dataset.v; paint(); } else if (b.closest('#lCur')) { st.c = b.dataset.v; paint(); } else if (b.hasAttribute('data-cancel')) closeSheet(); });
    const d = $('#lDel', sh); if (d) d.onclick = async () => { if (!(await confirmBox('Delete this loan?', W.loanName(l), 'Delete', true))) return; await W.deleteLoan(l.id); closeSheet(); bus.refresh(); };
    $('#lF', sh).onsubmit = async ev => {
      ev.preventDefault(); const a = W.parseAmt($('#lAmt', sh).value); if (!(a > 0)) { toast('Enter an amount above 0'); return; }
      await W.putLoan(Object.assign({}, l || { paid: [], closed: false, ts: Date.now() }, { kind: st.kind, c: st.c, a: W.r2(a), p0: Math.max(0, W.r2(W.parseAmt($('#lP0', sh).value) || 0)), party: $('#lParty', sh).value.trim().slice(0, 60), n: $('#lNote', sh).value.trim().slice(0, 140), d: $('#lDate', sh).value || W.today() }));
      closeSheet(); toast('Saved'); bus.refresh();
    };
    paint();
  });
}
function paySheet(l) {
  const rem = W.remOf(l);
  openSheet('Add payment', '<p class="muted">' + esc(W.loanName(l)) + ' · ' + W.money(rem, l.c) + ' left</p><form id="pF"><input class="field" id="pAmt" inputmode="decimal" value="' + rem + '" aria-label="Payment amount"><label class="lbl" for="pDate">Date</label><input class="field" type="date" id="pDate" value="' + W.today() + '"><button class="btn primary wide" type="submit">Save payment</button></form>', sh => {
    $('#pF', sh).onsubmit = async ev => {
      ev.preventDefault(); const a = W.parseAmt($('#pAmt', sh).value); if (!(a > 0)) return;
      const x = Object.assign({}, l, { paid: (l.paid || []).concat([{ a: W.r2(a), d: $('#pDate', sh).value || W.today() }]) });
      if (W.remOf(x) <= 0) { x.closed = true; x.closedOn = W.today(); }
      await W.putLoan(x); closeSheet(); toast(x.closed ? 'Paid off' : 'Payment saved'); bus.refresh();
    };
  });
}
function goalSheet() {
  openSheet('Savings goal', '<form id="gF"><label class="lbl" for="gA">Target in LKR</label><input class="field" id="gA" inputmode="decimal" value="' + (W.S.settings.goal ? Math.round(W.S.settings.goal) : '') + '"><p class="hint">Leave empty to remove the goal.</p><button class="btn primary wide" type="submit">Save</button></form>', sh => {
    $('#gF', sh).onsubmit = async ev => { ev.preventDefault(); const v = $('#gA', sh).value.trim() ? W.parseAmt($('#gA', sh).value) : 0; if (!(v >= 0)) return; await W.putSettings({ goal: Math.round(v) }); closeSheet(); bus.refresh(); };
  });
}

/* ---------- settings: rates (manual), categories, CSV ---------- */
function settingsSheet() {
  const s = W.S.settings;
  const catRows = g => W.catsOf(g).map((c, i) => '<div class="kv-row"><input class="field" data-ren="' + g + '|' + i + '" value="' + esc(c.name) + '" aria-label="Category name"><span></span><button class="disc sm" type="button" data-delcat="' + g + '|' + i + '" aria-label="Remove ' + esc(c.name) + '">' + icon('x', 16) + '</button></div>').join('') +
    '<div class="kv-row"><input class="field" id="new-' + g + '" placeholder="New category"><span></span><button class="disc sm" type="button" data-addcat="' + g + '" aria-label="Add category">' + icon('plus', 16) + '</button></div>';
  openSheet('Wallet settings', '<form id="rF" novalidate><div class="lbl">Exchange rates (change any time)</div>' +
    '<div class="grid2"><div><label class="lbl" for="rUm">1 USD = MVR</label><input class="field" id="rUm" inputmode="decimal" value="' + esc(s.um) + '"></div><div><label class="lbl" for="rUsd">1 USD = LKR</label><input class="field" id="rUsd" inputmode="decimal" value="' + esc(s.usd) + '"></div></div>' +
    '<div class="grid2"><div><label class="lbl" for="rMvr">1 MVR = LKR</label><input class="field" id="rMvr" inputmode="decimal" value="' + esc(s.mvr) + '"></div><div></div></div>' +
    '<p class="hint">Each saved entry keeps the rate it was saved with.' + (s.updated ? ' Last changed ' + esc(s.updated) + '.' : '') + '</p><button class="btn primary wide" type="submit">Save rates</button></form>' +
    '<div class="lbl">Maldives categories</div><div id="cMv">' + catRows('mv') + '</div><div class="lbl">Sri Lanka categories</div><div id="cLk">' + catRows('lk') + '</div>' +
    '<div class="lbl">Export / import</div><div class="row2"><button class="btn sm" type="button" id="csv">' + icon('up', 16) + 'Save CSV</button><button class="btn sm" type="button" id="imp">' + icon('down', 16) + 'Import CSV</button></div>' +
    '<p class="hint">CSV has the same columns as Finance Hub. Import adds entries and salary rows from a Finance Hub CSV.</p>', sh => {
    $('#rF', sh).onsubmit = async ev => {
      ev.preventDefault(); const u = W.parseAmt($('#rUsd', sh).value), m = W.parseAmt($('#rMvr', sh).value), um = W.parseAmt($('#rUm', sh).value);
      if (!(u > 0 && m > 0 && um > 0)) { toast('Rates must be numbers above 0'); return; }
      await W.putSettings({ usd: W.r2(u), mvr: W.r2(m), um: W.r2(um), updated: W.today() }); closeSheet(); toast('Rates saved'); bus.refresh();
    };
    const saveCats = async (g, list) => { await W.putSettings({ cats2: Object.assign({}, W.S.settings.cats2 || {}, { [g]: list }) }); };
    sh.addEventListener('change', async ev => { const i = ev.target; if (!i.dataset.ren) return; const [g, idx] = i.dataset.ren.split('|'); const list = W.catsOf(g).map(c => Object.assign({}, c)); const name = i.value.trim().slice(0, 30); if (!name) { i.value = list[+idx].name; return; } list[+idx].name = name; await saveCats(g, list); toast('Renamed'); });
    sh.addEventListener('click', async ev => {
      const del = ev.target.closest('[data-delcat]'), add = ev.target.closest('[data-addcat]');
      if (del) { const [g, i] = del.dataset.delcat.split('|'); const list = W.catsOf(g).map(c => Object.assign({}, c)); list.splice(+i, 1); await saveCats(g, list); del.closest('.kv-row').remove(); toast('Removed from the list'); }
      else if (add) { const g = add.dataset.addcat, inp = $('#new-' + g, sh), name = inp.value.trim().slice(0, 30); if (!name) return; const list = W.catsOf(g).map(c => Object.assign({}, c)); list.push({ k: 'c' + Date.now().toString(36), name, icon: 'dots' }); await saveCats(g, list); closeSheet(); settingsSheet(); toast('Added ' + name); }
    });
    $('#csv', sh).onclick = () => saveFile('Wallet_' + W.today() + '.csv', W.buildCsv(), 'text/csv');
    $('#imp', sh).onclick = async () => { const t = await pickFile('.csv,text/csv'); if (t == null) return; const n = await importCsv(t); closeSheet(); toast(n ? 'Imported ' + n + ' rows' : 'Nothing to import'); bus.refresh(); };
  });
}

/* Finance Hub CSV → entries and salary months. Skips rows already present (same date, amount, currency, note). */
function parseCsv(t) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < t.length; i++) { const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(f); f = ''; } else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; } else f += ch; }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
export async function importCsv(text) {
  await W.loadWallet();
  const rows = parseCsv(String(text).trim()); if (rows.length < 2) return 0;
  const H = rows[0].map(x => x.trim()), col = n => H.indexOf(n);
  if (col('date') < 0 || col('amount') < 0) return 0;
  const findCat = (g, name) => { const c = W.catsOf(g).find(x => x.name === name) || W.DEF_CATS[g].find(x => x.name === name); return c ? c.k : ''; };
  const subKey = n => Object.keys(W.SUBS).find(k => W.SUBS[k] === n) || 'general';
  const viaKey = n => Object.keys(W.VIA).find(k => W.VIA[k] === n) || (n ? 'Bank' : null);
  const seen = {}; W.S.entries.forEach(e => { seen[[e.d, W.r2(+e.a), e.c, e.n || ''].join('|')] = 1; });
  let n = 0;
  for (const r of rows.slice(1)) {
    const g = k => (r[col(k)] || '').trim();
    if (!g('date')) continue;
    if (g('category') === 'Salary') { const m = g('date').slice(0, 7); if (W.S.salary[m]) continue; await W.putSalary(m, { base: +g('base_usd') || 0, su: +g('sc_usd') || 0, sm: +g('sc_mvr') || 0, um: W.umRate(), rcv: g('type').indexOf('not received') < 0, ts: Date.now() }); n++; continue; }
    const region = g('region'), a = W.r2(+g('amount')), c = g('currency');
    if (!(a > 0)) continue;
    const key = [g('date'), a, c, g('note')].join('|'); if (seen[key]) continue; seen[key] = 1;
    const e = { d: g('date'), a, c, r: +g('rate_to_LKR') || 1, n: g('note'), pm: g('paid_from_salary') || g('date').slice(0, 7), ts: Date.now() + n };
    if (region === 'Remittance') Object.assign(e, { t: 'send', k: g('category') ? findCat('lk', g('category')) : '', via: viaKey(g('via')) });
    else if (region === 'Sri Lanka') Object.assign(e, { t: 'lk', k: findCat('lk', g('category')) || 'other', sub: g('sub_tag') ? subKey(g('sub_tag')) : undefined, via: null });
    else if (region === 'Maldives') Object.assign(e, { t: 'mv', k: findCat('mv', g('category')) || 'other', via: null });
    else continue;
    await W.putEntry(e); n++;
  }
  return n;
}

registerSource({ table: 'money', label: 'Wallet', icon: 'wallet', filter: r => r.wk === 'e',
  title: r => r.n || W.catOfEntry(r).name, sub: r => W.money(+r.a, r.c) + ' · ' + dayLabel(r.d), href: () => '#/wallet/history' });
