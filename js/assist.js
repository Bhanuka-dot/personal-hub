/* Assistant: the morning Brief, nudges and a suggested top 3, looking across every module.
   Pure: no database, no DOM. views/brief.js collects the data and passes it in; tests/assist.cjs runs it in Node.
   Input `d` (all optional):
     tasks[], checkins[], docs[{id, kind, st:{key,label,days}, renewing}], dates[] (upcomingDates), people[],
     contacts[] (dueContacts), trip {id,title,depart,ret,packLeft}, goals[], notes[], listOpen, wallet (walletSummary),
     advice[] (js/advice.js), callHome '', lastBackup 'YYYY-MM-DD', dismissed {key:1} for today.
   Vault rule: nothing here ever shows a document's name or number, only its kind. */
import { ymd, daysBetween, dayLabel, timeLabel } from './util.js';

const QUARTER = d => d.slice(0, 4) + '-Q' + (Math.floor((+d.slice(5, 7) - 1) / 3) + 1);
const open = t => t && t.status === 'open' && !t.del;
const byDue = (a, b) => (a.due || '9') < (b.due || '9') ? -1 : (a.due || '9') > (b.due || '9') ? 1 : (a.time || '99') < (b.time || '99') ? -1 : 1;
const ageOf = (t, today) => Math.max(0, daysBetween(ymd(new Date(t.cr || Date.now())), today));

/* ---------- suggested top 3 ---------- */
export function score(t, today) {
  let s = 0;
  if (t.due && t.due < today) s += 3 * Math.min(10, daysBetween(t.due, today));
  if (t.due === today) s += 4;
  if (t.due && t.due > today && daysBetween(today, t.due) <= 2) s += 1;
  s += 2 * Math.min(5, t.snoozes || 0);
  if (t.time) s += 1;
  if (t.list === 'call') s += 1;
  return s;
}
export function suggestTop3(tasks, today) {
  return (tasks || []).filter(t => open(t) && !(t.pri && t.priDate === today))
    .map(t => ({ t, s: score(t, today) })).filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s || byDue(a.t, b.t)).slice(0, 3).map(x => x.t);
}

/* ---------- nudges: one card each, with what to do ---------- */
export function nudges(d, today) {
  d = d || {};
  const out = [], tasks = (d.tasks || []).filter(open), dis = d.dismissed || {};
  const add = n => { if (!dis[n.key]) out.push(n); };
  tasks.forEach(t => {
    if ((t.snoozes || 0) >= 3) add({ key: 'snz:' + t.id, tone: 'warn', taskId: t.id, text: t.title, sub: 'Moved ' + t.snoozes + ' times. Do it, hand it off or drop it.', acts: ['done', 'drop', 'tomorrow'] });
    if (t.list === 'wait') { const a = daysBetween(t.due && t.due < today ? t.due : ymd(new Date(t.cr || Date.now())), today); if (a > 7) add({ key: 'wait:' + t.id, tone: 'warn', taskId: t.id, text: t.title, sub: 'Waiting ' + a + ' days. Chase it?', acts: ['chase', 'done'] }); }
    if (t.list === 'call' && t.due && daysBetween(t.due, today) > 3) add({ key: 'call:' + t.id, tone: 'warn', taskId: t.id, text: t.title, sub: 'Call is ' + daysBetween(t.due, today) + ' days late.', acts: ['done', 'tomorrow'] });
  });
  const people = {}; (d.people || []).forEach(p => { people[p.id] = p; });
  (d.dates || []).forEach(e => {
    if (e.kind !== 'birthday' || e.in > 7) return;
    const pid = String(e.key || '').split(':')[0], p = people[pid];
    const ideas = p && (p.gifts || []).filter(g => g.s !== 'given').length;
    if (p && !ideas) add({ key: 'gift:' + e.key + ':' + e.next, tone: 'info', href: e.href, text: e.label + (e.in === 0 ? ' today' : ' in ' + e.in + (e.in === 1 ? ' day' : ' days')), sub: 'No gift idea saved yet.', acts: ['open'] });
  });
  if (d.trip && d.trip.packLeft > 0) { const n = daysBetween(today, d.trip.depart); if (n >= 0 && n <= 7) add({ key: 'pack:' + d.trip.id, tone: 'warn', href: '#/travel/' + d.trip.id, text: d.trip.title + (n === 0 ? ' today' : ' in ' + n + (n === 1 ? ' day' : ' days')), sub: d.trip.packLeft + ' left to pack.', acts: ['open'] }); }
  (d.docs || []).forEach(x => { if (x.st && (x.st.key === 'expired' || (x.st.key === 'expiring' && !x.renewing))) add({ key: 'doc:' + x.id, tone: x.st.key === 'expired' ? 'bad' : 'warn', href: '#/vault', text: x.kind, sub: x.st.label + (x.renewing ? '' : '. Start the renewal.'), acts: ['open'] }); });
  const ci = (d.checkins || []).map(c => c.id).filter(Boolean).sort();
  const lastCi = ci.length ? ci[ci.length - 1] : '';
  if ((lastCi && daysBetween(lastCi, today) >= 3) || (!lastCi && tasks.length)) add({ key: 'ci:' + today, tone: 'info', href: '#/tasks/today', text: 'Daily check-in', sub: lastCi ? 'None for ' + daysBetween(lastCi, today) + ' days.' : 'Not started yet. One tap on Tasks › Today.', acts: ['open'] });
  const q = QUARTER(today);
  (d.goals || []).filter(g => g.quarter === q && !g.del).forEach(g => {
    const since = daysBetween(ymd(new Date(g.up || g.cr || Date.now())), today);
    if (since >= 14 && (g.progress || 0) < 100) add({ key: 'goal:' + g.id, tone: 'info', href: '#/goals', text: g.title, sub: 'Goal not moved in ' + since + ' days (' + (g.progress || 0) + '%).', acts: ['open'] });
  });
  (d.notes || []).forEach(n => { if (n.type === 'decision' && n.review && n.review <= today && !n.outcome) add({ key: 'dec:' + n.id, tone: 'info', href: '#/notes/' + n.id, text: n.title, sub: 'Decision due for review.', acts: ['open'] }); });
  if (!d.lastBackup || daysBetween(d.lastBackup, today) > 7) add({ key: 'bk:' + today, tone: 'warn', href: '#/apps', text: 'Back up', sub: d.lastBackup ? 'Last backup ' + daysBetween(d.lastBackup, today) + ' days ago.' : 'No backup yet. Deleting the icon deletes everything.', acts: ['backup'] });
  if (d.acctDays != null && d.acctDays > 30) add({ key: 'acct:' + today.slice(0, 7), tone: 'info', href: '#/wallet', text: 'Check your balances', sub: d.acctDays >= 999 ? 'No balance typed yet.' : 'Last checked ' + d.acctDays + ' days ago.', acts: ['open'] });
  (d.advice || []).filter(a => a.urgent).slice(0, 1).forEach(a => add({ key: 'adv:' + a.key + ':' + today.slice(0, 7), tone: a.tone || 'warn', href: '#/wallet', text: a.title, sub: a.text, acts: ['open'] }));
  const rank = { bad: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.tone] - rank[b.tone]);
}

/* ---------- the Brief ---------- */
export function brief(d, today) {
  d = d || {};
  const tasks = (d.tasks || []).filter(open);
  const overdue = tasks.filter(t => t.due && t.due < today).sort(byDue);
  const dueToday = tasks.filter(t => t.due === today).sort(byDue);
  const top = tasks.filter(t => t.pri && t.priDate === today).sort((a, b) => a.pri - b.pri);
  const suggested = top.length < 3 ? suggestTop3(tasks, today).slice(0, 3 - top.length) : [];
  const calls = tasks.filter(t => t.list === 'call').sort(byDue);
  const waiting = tasks.filter(t => t.list === 'wait').sort(byDue);
  const docs = (d.docs || []).filter(x => x.st && (x.st.key === 'expired' || (x.st.key === 'expiring' && x.st.days <= 60)));
  const dates = (d.dates || []).filter(e => e.in <= 14);
  const contacts = (d.contacts || []).slice(0, 3);
  const trip = d.trip && d.trip.depart && daysBetween(today, d.trip.depart) <= 14 ? d.trip : null;
  const q = QUARTER(today), goal = (d.goals || []).filter(g => g.quarter === q && g.main && !g.del)[0] || null;
  const nd = nudges(d, today);

  const s = [];
  const sec = (key, title, items, tone) => { if (items.length) s.push({ key, title, items, tone: tone || '' }); };
  const tItem = t => ({ taskId: t.id, text: t.title, sub: (t.list === 'call' ? 'Call · ' : t.list === 'wait' ? 'Waiting · ' : '') + (t.due ? dayLabel(t.due) : 'no date') + (t.time ? ' ' + timeLabel(t.time) : '') });
  sec('overdue', 'Overdue', overdue.map(tItem), 'bad');
  sec('today', 'Due today', dueToday.map(tItem));
  if (d.callHome) sec('callhome', 'Call home', [{ text: d.callHome, sub: 'Window open now', act: 'called' }]);
  sec('calls', 'Calls to make', calls.filter(t => !t.due || t.due > today).slice(0, 5).map(tItem));
  sec('waiting', 'Waiting on', waiting.map(t => Object.assign(tItem(t), { sub: 'Waiting ' + ageOf(t, today) + ' days' })));
  sec('docs', 'Documents', docs.map(x => ({ href: '#/vault', text: x.kind, sub: x.st.label })), docs.some(x => x.st.key === 'expired') ? 'bad' : 'warn');
  sec('family', 'Family', dates.map(e => ({ href: e.href, text: e.label + (e.age ? ' (' + e.age + ')' : ''), sub: e.in === 0 ? 'today' : e.in === 1 ? 'tomorrow' : 'in ' + e.in + ' days · ' + dayLabel(e.next) }))
    .concat(contacts.map(p => ({ href: '#/family/' + p.id, text: 'Get in touch: ' + p.name, sub: p.over ? p.over + ' days past your rhythm' : 'due today' }))));
  if (trip) { const n = daysBetween(today, trip.depart); sec('trip', 'Trip', [{ href: '#/travel/' + trip.id, text: trip.title, sub: (n > 1 ? 'in ' + n + ' days' : n === 1 ? 'tomorrow' : n === 0 ? 'today' : 'away') + (trip.packLeft ? ' · ' + trip.packLeft + ' left to pack' : '') }]); }
  if (d.wallet && d.wallet.any) sec('wallet', 'Wallet', [{ href: '#/wallet', text: d.wallet.name + (d.wallet.received ? '' : ' · not in yet'), sub: d.wallet.line || '' }].concat((d.advice || []).slice(0, 2).map(a => ({ href: '#/wallet', text: a.title, sub: a.text, tone: a.tone }))));
  if (goal) sec('goal', 'Goal this quarter', [{ href: '#/goals', text: goal.title, sub: (goal.progress || 0) + '% done' }]);
  if (d.listOpen) sec('list', 'Check list', [{ href: '#/lists', text: d.listOpen + ' to get', sub: (d.listTop || []).slice(0, 3).join(', ') }]);

  /* the short lines for the Home card */
  const lines = [];
  if (overdue.length) lines.push({ tone: 'bad', text: overdue.length + ' overdue · ' + overdue[0].title });
  if (dueToday.length) lines.push({ tone: '', text: dueToday.length + ' due today' + (dueToday[0] ? ' · ' + dueToday[0].title : '') });
  if (d.callHome) lines.push({ tone: 'warn', text: d.callHome + ' · window open' });
  if (docs.length) lines.push({ tone: 'warn', text: docs[0].kind + ' · ' + docs[0].st.label });
  if (dates.length) lines.push({ tone: '', text: dates[0].label + (dates[0].in === 0 ? ' today' : ' in ' + dates[0].in + 'd') });
  if (trip) lines.push({ tone: '', text: trip.title + ' ' + (daysBetween(today, trip.depart) > 0 ? 'in ' + daysBetween(today, trip.depart) + 'd' : 'now') });
  if (waiting.length) lines.push({ tone: '', text: waiting.length + ' waiting on others' });
  if (!lines.length) lines.push({ tone: 'ok', text: tasks.length ? 'Nothing due today. Pick a priority.' : 'All clear. Add something with +.' });

  return { today, sections: s, top, suggested, nudges: nd, lines, counts: { overdue: overdue.length, today: dueToday.length, nudges: nd.length } };
}

/* ---------- plain text (share sheet / Notion paste) ---------- */
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const dmy = s => s.slice(8, 10) + ' ' + MON[+s.slice(5, 7) - 1] + ' ' + s.slice(0, 4);
export function briefText(b, md) {
  const L = [md ? '## ' + dmy(b.today) : 'Brief · ' + dmy(b.today)];
  const three = b.top.length ? b.top : b.suggested;
  if (three.length) { L.push(''); L.push(md ? '### Top 3' : 'Top 3' + (b.top.length ? ':' : ' (suggested):')); three.forEach((t, i) => L.push((md ? '- [ ] ' : (i + 1) + '. ') + t.title)); }
  b.sections.forEach(s => { L.push(''); L.push(md ? '### ' + s.title : s.title + ':'); s.items.forEach(i => L.push('- ' + i.text + (i.sub ? ' — ' + i.sub : ''))); });
  if (b.nudges.length) { L.push(''); L.push(md ? '### Nudges' : 'Nudges:'); b.nudges.forEach(n => L.push('- ' + n.text + ' — ' + n.sub)); }
  return L.filter((x, i, a) => !(x === '' && (i === 0 || a[i - 1] === ''))).join('\n').trim() + '\n';
}
