/* Wallet model. Logic ported from Finance Hub (salary periods, Maldives / Sri Lanka / remittances, loans).
   Storage: IndexedDB table `money`, one record per entry (wk 'e'), salary month (wk 's', id 'sal-YYYY-MM')
   and loan (wk 'l'). Rates, categories and goal live in settings key 'wallet'. Nothing leaves the device. */
import { db, all, put, patch, getSetting, setSetting } from './db.js';
import { uid } from './util.js';
import { advise, accountBalance } from './advice.js';

/* ---------- regions & categories ---------- */
export const COL = { mv: '#9fb9c4', lk: '#F0A44B', rem: '#ADAEB5', save: '#9fd3b0' };
export const DEF_CATS = {
  mv: [
    { k: 'phone', name: 'Phone & Data', icon: 'phone' },
    { k: 'food', name: 'Food', icon: 'food' },
    { k: 'personal', name: 'Personal Expenses', icon: 'person' },
    { k: 'loans', name: 'Loans / Advances', icon: 'receipt' }
  ],
  lk: [
    { k: 'house', name: 'House Rent', icon: 'home' },
    { k: 'car', name: 'Car Expenses', icon: 'car' },
    { k: 'family', name: 'Family Support', icon: 'people' },
    { k: 'shopping', name: 'Shopping', icon: 'bag' },
    { k: 'loans', name: 'Loan Payments', icon: 'receipt' },
    { k: 'savings', name: 'Savings', icon: 'bank' }
  ]
};
const ALIAS = { mv: {}, lk: { vehicle: 'car', sshop: 'shopping', shop: 'shopping' } };
const LK_ONLY = { house: 1, car: 1, vehicle: 1, family: 1, sshop: 1, shop: 1, shopping: 1, savings: 1 };
const FALLBACK_CAT = { k: 'other', name: 'Other', icon: 'dots' };
export const REM_CAT = { k: '', name: 'Sent to Sri Lanka', icon: 'send' };
export const SUBS = { general: 'General Family', mother: 'Mother', brother: 'Brother' };
export const REGION = { mv: { name: 'Maldives', tag: 'MVR / USD' }, lk: { name: 'Sri Lanka', tag: 'LKR' }, rem: { name: 'Sent home', tag: 'USD → LKR' } };
export const LOAN_KINDS = { advance: { name: 'Salary advance', owe: true }, borrowed: { name: 'I borrowed', owe: true }, lent: { name: 'I lent', owe: false } };
export const VIA = { Bank: 'Bank transfer', App: 'Online app' };
export const SYM = { LKR: 'Rs', USD: '$', MVR: 'MVR' };

/* ---------- helpers ---------- */
const pad = n => String(n).padStart(2, '0');
export const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const today = () => ymd(new Date());
export const curMonth = () => today().slice(0, 7);
export const addMonths = (m, k) => { let y = +m.slice(0, 4), mo = +m.slice(5, 7) + k; while (mo > 12) { mo -= 12; y++; } while (mo < 1) { mo += 12; y--; } return y + '-' + pad(mo); };
const mDate = m => new Date(+m.slice(0, 4), +m.slice(5, 7) - 1, 1);
export const monthOnly = m => mDate(m).toLocaleString('en-US', { month: 'long' });
export const monthShort = m => mDate(m).toLocaleString('en-US', { month: 'short' });
export const parseAmt = v => { const n = parseFloat(String(v).replace(/[,\s]/g, '')); return isFinite(n) ? n : NaN; };
export const r2 = n => Math.round(n * 100) / 100;
const fmtInt = n => Math.round(n).toLocaleString('en-US');
const dec = a => (+a).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const rs = n => (Math.round(n) < 0 ? '−' : '') + 'Rs ' + fmtInt(Math.abs(n));
export const usdR = n => (Math.round(n) < 0 ? '−' : '') + '$' + fmtInt(Math.abs(n));
export const money = (n, c) => { const neg = n < -0.004, a = Math.abs(n); return (neg ? '−' : '') + (c === 'LKR' ? 'Rs ' + fmtInt(a) : c === 'USD' ? '$' + dec(a) : 'MVR ' + dec(a)); };
export const salaryName = m => monthOnly(m) + (m.slice(0, 4) !== curMonth().slice(0, 4) ? ' ' + m.slice(0, 4) : '') + ' salary';
const isMonth = v => typeof v === 'string' && /^\d{4}-\d{2}$/.test(v);

/* ---------- state ---------- */
export const DEFAULT_SETTINGS = { usd: 330, mvr: 21.5, um: 15.42, goal: 0, updated: '' };
const DEFAULT_BASE = 0;
export const S = { entries: [], loans: {}, salary: {}, accounts: [], adjs: [], settings: Object.assign({}, DEFAULT_SETTINGS), loaded: false };
export async function loadWallet() {
  const rows = await all('money');
  S.entries = rows.filter(r => r.wk === 'e');
  S.accounts = rows.filter(r => r.wk === 'a').sort((a, b) => (a.cr || 0) - (b.cr || 0));
  S.adjs = rows.filter(r => r.wk === 'x');
  S.loans = {}; rows.filter(r => r.wk === 'l').forEach(r => { S.loans[r.id] = r; });
  S.salary = {}; rows.filter(r => r.wk === 's').forEach(r => { S.salary[r.month] = r; });
  S.settings = Object.assign({}, DEFAULT_SETTINGS, await getSetting('wallet', {}));
  S.loaded = true;
}
export const usdRate = () => +S.settings.usd || DEFAULT_SETTINGS.usd;
export const mvrRate = () => +S.settings.mvr || DEFAULT_SETTINGS.mvr;
export const umRate = () => +S.settings.um || DEFAULT_SETTINGS.um;
export const rateNow = c => c === 'USD' ? usdRate() : c === 'MVR' ? mvrRate() : 1;
export const lkrOf = e => (+e.a) * (+e.r || 1);

/* ---------- categories ---------- */
export function kindOf(e) {
  if (e.t === 'send') return 'rem';
  if (e.t === 'i') return 'inc';
  if (e.t === 'lk') return 'lk';
  if (e.c === 'LKR') return 'lk';
  if (e.t === 'e' && LK_ONLY[e.k]) return 'lk';
  return 'mv';
}
export const canon = (region, k) => (ALIAS[region] && ALIAS[region][k]) || k;
export function catsOf(region) { const c = S.settings.cats2 && S.settings.cats2[region]; return Array.isArray(c) ? c : DEF_CATS[region]; }
export function catFor(region, k) {
  const ck = canon(region, k);
  return catsOf(region).find(c => c.k === ck) || DEF_CATS[region].find(c => c.k === ck) || Object.assign({}, FALLBACK_CAT, { k: ck });
}
export function catOfEntry(e) { const kd = kindOf(e); if (kd === 'rem') return REM_CAT; if (kd === 'inc') return { k: e.k, name: 'Income (older entry)', icon: 'wallet' }; return catFor(kd, e.k); }
export const taggedSend = e => e.t === 'send' && !!e.k;

/* ---------- salary periods ---------- */
export const periodOf = e => isMonth(e.pm) ? e.pm : String(e.d || '').slice(0, 7);
export const periodEntries = p => S.entries.filter(e => periodOf(e) === p);
export function isReceived(m) { const s = S.salary[m]; if (!s) return false; if (s.rcv === true) return true; if (s.rcv === false) return false; return m < curMonth(); }
export function latestReceived(upTo) { const ks = Object.keys(S.salary).filter(k => k <= upTo && isReceived(k)).sort(); return ks[ks.length - 1] || null; }
export const spendPeriod = () => latestReceived(curMonth()) || curMonth();
export const addPeriodFor = view => isReceived(view) ? view : (latestReceived(view) || view);
export function periodChoices(def, keep) {
  const set = {}; [def, curMonth()].forEach(m => { set[m] = 1; });
  for (let i = 0; i < 3; i++) { const m = addMonths(curMonth(), -i); if (S.salary[m]) set[m] = 1; }
  if (isMonth(keep)) set[keep] = 1;
  return Object.keys(set).filter(m => m <= curMonth()).sort();
}
function carryBase(m) { const ks = Object.keys(S.salary).filter(k => k < m).sort(); const last = ks[ks.length - 1]; return last ? (+S.salary[last].base || 0) : DEFAULT_BASE; }
export function salaryRec(m) {
  const o = S.salary[m];
  if (o) return { base: +o.base || 0, su: +o.su || 0, sm: +o.sm || 0, sc: +o.sc || 0, saved: true, received: isReceived(m), carry: carryBase(m) };
  return { base: 0, su: 0, sm: 0, sc: 0, saved: false, received: false, carry: carryBase(m) };
}
export const salLKR = r => (r.base + r.su) * usdRate() + r.sm * mvrRate();
export const salUSD = r => r.base + r.su + r.sm / umRate();

export function monthStats(m) {
  const es = periodEntries(m), rec = salaryRec(m), um = umRate(), usd = usdRate(), got = rec.received;
  const st = { rec, entries: es, usdIn: got ? rec.base + rec.su : 0, mvrIn: got ? rec.sm : 0, usdOut: 0, mvrOut: 0, remLkr: 0, remUsd: 0, rems: [], mvUsd: 0, mvMvr: 0, mvCat: {}, lkSpent: 0, lkSaved: 0, lkCat: {}, lkSub: {} };
  const addLk = (k, sub, v) => {
    const ck = canon('lk', k);
    if (ck === 'savings') { st.lkSaved += v; return; }
    st.lkSpent += v; st.lkCat[ck] = (st.lkCat[ck] || 0) + v;
    if (ck === 'family') { const s = SUBS[sub] ? sub : 'general'; st.lkSub[s] = (st.lkSub[s] || 0) + v; }
  };
  es.forEach(e => {
    const kd = kindOf(e), v = lkrOf(e), a = +e.a || 0;
    if (kd === 'rem') {
      st.remLkr += v; st.rems.push(e);
      if (e.c === 'USD') { st.usdOut += a; st.remUsd += a; }
      else if (e.c === 'MVR') { st.mvrOut += a; st.remUsd += a / um; }
      else { st.usdOut += v / usd; st.remUsd += v / usd; }
      if (taggedSend(e)) addLk(e.k, e.sub, v);
    } else if (kd === 'mv') {
      const ck = canon('mv', e.k), c = st.mvCat[ck] || (st.mvCat[ck] = { usd: 0, mvr: 0, eq: 0 });
      if (e.c === 'USD') { st.usdOut += a; st.mvUsd += a; c.usd += a; c.eq += a; }
      else { st.mvrOut += a; st.mvMvr += a; c.mvr += a; c.eq += a / um; }
    } else if (kd === 'lk') addLk(e.k, e.sub, v);
  });
  st.usdBal = st.usdIn - st.usdOut;
  st.mvrBal = st.mvrIn - st.mvrOut;
  st.salUsd = got ? salUSD(rec) : 0; st.sal = got ? salLKR(rec) : 0;
  st.mvEq = st.mvUsd + st.mvMvr / um;
  st.leftUsd = st.usdBal + st.mvrBal / um;
  st.leftLkr = st.usdBal * usd + st.mvrBal * mvrRate();
  st.lkBal = st.remLkr - st.lkSpent - st.lkSaved;
  return st;
}
export function savedAllTime() { let t = 0; S.entries.forEach(e => { const kd = kindOf(e); if ((kd === 'lk' || taggedSend(e)) && canon('lk', e.k) === 'savings') t += lkrOf(e); }); return t; }

/* entries filed under a salary that hasn't arrived, which the salary on screen probably paid for */
export function strayFor(view) {
  const keep = S.settings.keep || {};
  if (!isReceived(view)) {
    const target = latestReceived(view), list = keep[view] ? [] : periodEntries(view);
    return list.length && target ? { list, target, from: [view], here: false } : null;
  }
  if (view !== spendPeriod()) return null;
  const list = [], from = [];
  for (let m = addMonths(view, 1); m <= curMonth(); m = addMonths(m, 1)) { if (keep[m]) continue; const es = periodEntries(m); if (es.length) { list.push.apply(list, es); from.push(m); } }
  return list.length ? { list, target: view, from, here: true } : null;
}

/* ---------- loans ---------- */
export const loansList = () => Object.keys(S.loans).map(k => S.loans[k]);
export const paidOf = l => (+l.p0 || 0) + (Array.isArray(l.paid) ? l.paid : []).reduce((s, p) => s + (+p.a || 0), 0);
export const remOf = l => Math.max(0, r2((+l.a || 0) - paidOf(l)));
export const loanName = l => l.party || l.n || (LOAN_KINDS[l.kind] || {}).name || 'Loan';
export const payableLoans = (c, keepId) => loansList().filter(l => l.c === c && LOAN_KINDS[l.kind] && LOAN_KINDS[l.kind].owe && ((!l.closed && remOf(l) > 0) || l.id === keepId)).sort((a, b) => a.d < b.d ? 1 : -1);
export function loanTotals() {
  let owe = 0, owed = 0, open = 0, adv = 0, borrowed = 0;
  loansList().forEach(l => { if (l.closed) return; const rem = remOf(l); if (rem <= 0) return; open++; const v = rem * rateNow(l.c); if (LOAN_KINDS[l.kind] && LOAN_KINDS[l.kind].owe) { owe += v; if (l.kind === 'advance') adv += v; else borrowed += v; } else owed += v; });
  return { owe, owed, open, adv, borrowed };
}

/* ---------- writes (IndexedDB) ---------- */
export async function putEntry(e) {
  const rec = Object.assign({}, e, { wk: 'e', m: String(e.d).slice(0, 7) });
  if (!rec.id) rec.id = uid();
  const saved = await put('money', rec);
  const i = S.entries.findIndex(x => x.id === saved.id);
  if (i >= 0) S.entries[i] = saved; else S.entries.push(saved);
  return saved;
}
export async function deleteEntry(id) { await patch('money', id, { del: 1 }); S.entries = S.entries.filter(x => x.id !== id); }
export async function restoreEntry(e) { await patch('money', e.id, { del: 0 }); await loadWallet(); }
export async function putSalary(m, val) { const saved = await put('money', Object.assign({}, S.salary[m] || {}, val, { id: 'sal-' + m, wk: 's', month: m })); S.salary[m] = saved; return saved; }
export async function putLoan(l) { const rec = Object.assign({}, l, { wk: 'l' }); if (!rec.id) rec.id = uid(); const saved = await put('money', rec); S.loans[saved.id] = saved; return saved; }
export async function deleteLoan(id) { await patch('money', id, { del: 1 }); delete S.loans[id]; }
/* accounts (wk 'a'): where money sits. Balance corrections (wk 'x') never count as spending. */
export const ACCOUNT_PRESETS = [{ name: 'Cash', c: 'MVR', salary: 'mvr' }, { name: 'Maldives bank', c: 'USD', salary: 'usd' }, { name: 'Sri Lanka bank', c: 'LKR', salary: '' }];
export const accountsOpen = () => S.accounts.filter(a => !a.archived);
export async function putAccount(a) { const saved = await put('money', Object.assign({}, a, { wk: 'a' })); const i = S.accounts.findIndex(x => x.id === saved.id); if (i >= 0) S.accounts[i] = saved; else S.accounts.push(saved); return saved; }
export async function deleteAccount(id) { await patch('money', id, { del: 1 }); S.accounts = S.accounts.filter(a => a.id !== id); }
export async function putAdj(acct, a, d) { const saved = await put('money', { wk: 'x', acct, a: r2(a), d: d || today() }); S.adjs.push(saved); return saved; }
export async function deleteAdj(id) { await patch('money', id, { del: 1 }); S.adjs = S.adjs.filter(x => x.id !== id); }
/* received salary parts with the date they count from (the 1st of the salary month) */
export function salaryParts() {
  const out = [];
  Object.keys(S.salary).forEach(m => { if (!isReceived(m)) return; const r = salaryRec(m), d = m + '-01'; if (r.base + r.su) out.push({ part: 'usd', a: r.base + r.su, d }); if (r.sm) out.push({ part: 'mvr', a: r.sm, d }); });
  return out;
}
export async function putSettings(o) { S.settings = Object.assign({}, S.settings, o); await setSetting('wallet', S.settings); }

/* keep one payment per linked expense on the loan; amount 0 removes it */
export async function linkPayment(loanId, entryId, a, d) {
  const l = S.loans[loanId]; if (!l) return;
  const x = Object.assign({}, l, { paid: (l.paid || []).filter(p => p.e !== entryId) });
  if (a > 0) x.paid.push({ a: r2(a), d: d || today(), e: entryId });
  const rem = remOf(x);
  if (rem <= 0 && !x.closed) { x.closed = true; x.closedOn = today(); x.auto = true; }
  else if (rem > 0 && x.closed && x.auto) { x.closed = false; x.auto = false; }
  await putLoan(x);
}

/* ---------- CSV (same columns as Finance Hub) ---------- */
const KIND_LABEL = { rem: 'Sent to Sri Lanka', mv: 'Maldives expense', lk: 'Sri Lanka expense', inc: 'Income (older entry)' };
const REGION_LABEL = { rem: 'Remittance', mv: 'Maldives', lk: 'Sri Lanka', inc: '' };
export function buildCsv() {
  const rows = [['date', 'paid_from_salary', 'region', 'type', 'category', 'sub_tag', 'via', 'amount', 'currency', 'rate_to_LKR', 'LKR', 'note', 'base_usd', 'sc_usd', 'sc_mvr']];
  S.entries.slice().sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : (a.ts || 0) - (b.ts || 0)).forEach(e => {
    const kd = kindOf(e);
    const cat = kd === 'rem' ? (taggedSend(e) ? catFor('lk', e.k).name : '') : catOfEntry(e).name;
    const sub = kd === 'lk' && canon('lk', e.k) === 'family' ? (SUBS[e.sub] || SUBS.general) : '';
    rows.push([e.d, periodOf(e), REGION_LABEL[kd], KIND_LABEL[kd], cat, sub, e.via ? (VIA[e.via] || e.via) : '', e.a, e.c, r2(+e.r || 1), Math.round(lkrOf(e)), e.n || '', '', '', '']);
  });
  Object.keys(S.salary).sort().forEach(m => {
    const s = S.salary[m], r = { base: +s.base || 0, su: +s.su || 0, sm: +s.sm || 0 };
    rows.push([m, m, 'Maldives', isReceived(m) ? 'Monthly salary' : 'Monthly salary (not received yet)', 'Salary', '', '', r2(salUSD(r)), 'USD', usdRate(), Math.round(salLKR(r)), '', r.base, r.su, r.sm]);
  });
  return rows.map(r => r.map(v => { const s = String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\n');
}

/* small summary for the Home dashboard and the Apps tile */
/* ---------- assistant: advice and account balances ---------- */
export function walletAdvice() {
  const period = spendPeriod(), prev = Object.keys(S.salary).filter(m => m < period && isReceived(m)).sort().slice(-3).map(monthStats);
  const cats = {}; DEF_CATS.mv.concat(catsOf('mv')).forEach(c => { cats[c.k] = c.name; });
  const loans = loansList().filter(l => !l.closed).map(l => ({ id: l.id, name: loanName(l), c: l.c, rem: remOf(l), owe: !!(LOAN_KINDS[l.kind] && LOAN_KINDS[l.kind].owe), paid: l.paid || [] }));
  return advise({ today: today(), period, received: isReceived(period), cur: monthStats(period), prev, loans, ratesUpdated: S.settings.updated || '', cats });
}
export const balanceOf = a => accountBalance(a, S.entries, S.adjs, salaryParts());
export async function walletSummary() {
  if (!S.loaded) await loadWallet();
  const m = spendPeriod(), st = monthStats(m), lt = loanTotals();
  return { m, name: salaryName(m), received: isReceived(m), usdBal: st.usdBal, mvrBal: st.mvrBal, remLkr: st.remLkr, loans: lt.open, any: S.entries.length + Object.keys(S.salary).length > 0 };
}
