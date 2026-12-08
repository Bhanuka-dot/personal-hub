/* Tell box: one line typed or dictated → the right place. Pure (no DB, no DOM); views/taskui.js saves it.
     money  "spent 250 mvr lunch"  "paid $40 phone"  "sent 300 usd home"  "rent 45000 rs"  "saved 20000 lkr"  "fuel 3500 rs from cash"
     list   "buy rice 5kg x2, eggs, milk !"   "list: soap, bread"
     note   "note: …"  "idea: …"  "lesson: …"  "snippet: …"  "decided … because …"
     task   anything else (Quick Capture words still work: tmrw 7pm @call @wait ! #tag every week)
   route(text, ctx, force) → { kind, label, chips[], ...fields }. ctx = { cats:{mv:[{k,name}],lk:[…]}, accounts:[{id,name,c}] } */
import { parseCapture } from './capture.js';

const cap = s => s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/^[\s,:;.\-–]+|[\s,:;.\-–]+$/g, '').trim();
const SYM = { MVR: 'MVR ', USD: '$', LKR: 'Rs ' };
const fmtAmt = (a, c) => (c === 'USD' ? '$' : SYM[c]) + a.toLocaleString('en-US', { maximumFractionDigits: 2 });

/* category words → wallet category keys (built-in categories; custom names from ctx are matched too) */
const MV_WORDS = {
  phone: ['phone', 'data', 'recharge', 'top up', 'topup', 'reload', 'internet', 'sim'],
  food: ['food', 'lunch', 'dinner', 'breakfast', 'coffee', 'tea', 'snack', 'snacks', 'meal', 'restaurant', 'cafe', 'groceries', 'grocery', 'water'],
  personal: ['personal', 'haircut', 'laundry', 'clothes', 'toiletries', 'medicine', 'pharmacy', 'gym'],
  loans: ['loan', 'advance', 'repay', 'repayment', 'installment', 'instalment']
};
const LK_WORDS = {
  house: ['rent', 'house', 'electricity', 'water bill', 'utility', 'utilities'],
  car: ['car', 'fuel', 'petrol', 'diesel', 'vehicle', 'service', 'tyre', 'tyres', 'insurance'],
  family: ['family', 'mother', 'mom', 'mum', 'amma', 'brother', 'father', 'dad'],
  shopping: ['shopping', 'shop', 'clothes'],
  loans: ['loan', 'leasing', 'installment', 'instalment', 'repay'],
  savings: ['saved', 'save', 'saving', 'savings', 'fd', 'fixed deposit']
};
const SUB_WORDS = { mother: ['mother', 'mom', 'mum', 'amma'], brother: ['brother'] };
const has = (s, w) => new RegExp('(^|[^a-z])' + w.replace(/ /g, '\\s+') + '([^a-z]|$)', 'i').test(s);
function catFrom(s, words, custom) {
  for (const c of (custom || [])) if (c && c.name && has(s, c.name.toLowerCase())) return c.k;
  for (const k in words) if (words[k].some(w => has(s, w))) return k;
  return '';
}

/* amount + currency anywhere in the line: "$40", "40$", "250 mvr", "mvr250", "rs 45,000", "45000lkr", "250 rf" */
const CUR = '(mvr|rf|rufiyaa|usd|dollars?|\\$|lkr|rs\\.?|rupees?)';
function cur(w) { w = w.toLowerCase(); return /^(mvr|rf|rufiyaa)$/.test(w) ? 'MVR' : /^(usd|dollars?|\$)$/.test(w) ? 'USD' : 'LKR'; }
function amountOf(s) {
  let m = s.match(new RegExp('(^|\\s)' + CUR + ' ?(\\d[\\d,]*(?:\\.\\d+)?)(?=\\s|$|[.,;])', 'i'));
  if (m) return { a: +m[3].replace(/,/g, ''), c: cur(m[2]), raw: m[0] };
  m = s.match(new RegExp('(^|\\s)(\\d[\\d,]*(?:\\.\\d+)?) ?' + CUR + '(?=\\s|$|[.,;])', 'i'));
  if (m) return { a: +m[2].replace(/,/g, ''), c: cur(m[3]), raw: m[0] };
  m = s.match(/(^|\s)(\d[\d,]*(?:\.\d+)?)(?=\s|$|[.,;])/);
  if (m) return { a: +m[2].replace(/,/g, ''), c: '', raw: m[0] };
  return null;
}
const MONEY_VERB = /^(spent|spend|paid|pay|bought|cost|sent|send|saved|save|transferred|gave)\b/i;

function money(s, ctx) {
  const am = amountOf(s); if (!am || !(am.a > 0)) return null;
  const verb = (s.match(MONEY_VERB) || [''])[0].toLowerCase();
  const cats = (ctx && ctx.cats) || {};
  const lkCat = catFrom(s, LK_WORDS, cats.lk), mvCat = catFrom(s, MV_WORDS, cats.mv);
  /* only treat a bare number as money when the line clearly talks about money */
  if (!am.c && !verb) return null;
  const sending = /^(sent|send|transferred)$/.test(verb) || /\b(sent|send) home\b|\bhome\b.*\b(sent|send)\b/i.test(s);
  const saving = /^(saved|save)$/.test(verb) || lkCat === 'savings';
  let c = am.c, t, k;
  if (sending) { t = 'send'; c = c || 'USD'; k = lkCat && lkCat !== 'savings' ? lkCat : ''; }
  else if (saving) { if (c && c !== 'LKR') { t = 'send'; k = 'savings'; } else { t = 'lk'; c = 'LKR'; k = 'savings'; } }
  else if (c === 'LKR' || (!c && lkCat && !mvCat)) { t = 'lk'; c = 'LKR'; k = lkCat || 'other'; }
  else { t = 'mv'; c = c || 'MVR'; k = mvCat || (lkCat === 'loans' ? 'loans' : ''); }
  let sub;
  if (k === 'family') { sub = 'general'; for (const x in SUB_WORDS) if (SUB_WORDS[x].some(w => has(s, w))) sub = x; }
  /* account: "from cash", "bml", any saved account name */
  let acct = '';
  (ctx && ctx.accounts || []).forEach(a => { if (!acct && a.name && has(s, a.name.toLowerCase())) acct = a.id; });
  if (!acct && /\bcash\b/i.test(s)) { const c2 = (ctx && ctx.accounts || []).find(a => /cash/i.test(a.name) && a.c === c); if (c2) acct = c2.id; }
  let n = s.replace(am.raw, ' ').replace(MONEY_VERB, ' ').replace(/\b(on|for|to|from|at|in|of|my|the|a|home)\b/gi, ' ');
  (ctx && ctx.accounts || []).forEach(a => { if (a.name) n = n.replace(new RegExp(a.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'ig'), ' '); });
  n = cap(clean(n.replace(/\bcash\b/gi, ' ')));
  const where = t === 'send' ? 'Sent home' : t === 'lk' ? 'Sri Lanka' : 'Maldives';
  return { kind: 'money', entry: { t, a: Math.round(am.a * 100) / 100, c, k, sub, n, acct }, label: 'Wallet', chips: [where, fmtAmt(am.a, c)].concat(k ? [k === 'savings' ? 'Savings' : k] : t === 'send' ? [] : ['pick a category']).concat(n ? ['“' + n + '”'] : []) };
}

function list(s) {
  const m = s.match(/^(buy|get|pick up|shopping|list|add to (?:the )?list|to buy)\s*:?\s+/i);
  if (!m) return null;
  const rest = s.slice(m[0].length);
  const items = rest.split(/\s*(?:,|;|\band\b|\n)\s*/i).map(x => clean(x)).filter(Boolean);
  if (!items.length) return null;
  return { kind: 'list', items, label: 'Check list', chips: [items.length + (items.length === 1 ? ' item' : ' items')].concat(items.slice(0, 4)) };
}

const NOTE_TYPES = { note: 'note', idea: 'idea', lesson: 'lesson', learned: 'lesson', learnt: 'lesson', snippet: 'snippet', decision: 'decision' };
function note(s) {
  let m = s.match(/^(note|idea|lesson|learned|learnt|snippet|decision)\b\s*(?:that)?\s*:?\s*/i), type, body;
  if (m) { type = NOTE_TYPES[m[1].toLowerCase()]; body = s.slice(m[0].length); }
  else if (/^decided\b/i.test(s)) { type = 'decision'; body = s.replace(/^decided\s*(to\s+)?/i, ''); }
  else return null;
  body = clean(body); if (!body) return null;
  let reason = '';
  if (type === 'decision') { const b = body.split(/\s+because\s+/i); if (b.length > 1) { body = clean(b[0]); reason = cap(clean(b.slice(1).join(' because '))); } }
  const cut = body.search(/[.!?](\s|$)|\n/), first = cut > 0 ? body.slice(0, cut) : body;
  const title = cap(first.length > 70 ? first.slice(0, 67).replace(/\s+\S*$/, '') + '…' : first);
  return { kind: 'note', note: { type, title, body: cap(body), reason }, label: 'Notes', chips: [cap(type), title] };
}

function task(s) {
  const p = parseCapture(s);
  if (!p.title) return null;
  return { kind: 'task', task: p, label: p.list === 'call' ? 'Calls' : p.list === 'wait' ? 'Waiting on' : 'Tasks', chips: [] };
}

export const KINDS = { task: 'Task', money: 'Wallet', list: 'Check list', note: 'Note' };
export function route(text, ctx, force) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (force === 'task') return task(s);
  if (force === 'list') return list(/^(buy|get|list)\b/i.test(s) ? s : 'list: ' + s);
  if (force === 'note') return note(/^(note|idea|lesson|snippet|decision|decided)\b/i.test(s) ? s : 'note: ' + s);
  if (force === 'money') return money(MONEY_VERB.test(s) ? s : 'spent ' + s, ctx);
  return note(s) || list(s) || money(s, ctx) || task(s);
}
