/* Phase 6 logic: Brief, nudges, top 3, Tell box routing, Wallet advice, account balances.
   Pure modules, no browser:  node tests/assist.cjs
   The js/ folder is copied to a temp folder marked as ES modules so Node can import it unchanged. Made-up data only. */
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ph-assist-'));
['util.js', 'capture.js', 'assist.js', 'tell.js', 'advice.js'].forEach(f => fs.copyFileSync(path.join(__dirname, '..', 'js', f), path.join(tmp, f)));
fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');

let n = 0, fail = 0;
const t = (name, fn) => { try { fn(); n++; console.log('PASS ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n  ' + e.message); } };
const pad = x => String(x).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const T = ymd(new Date()), add = k => { const d = new Date(); d.setDate(d.getDate() + k); return ymd(d); };
const ms = k => Date.now() + k * 864e5;

(async () => {
  const A = await import(path.join(tmp, 'assist.js'));
  const L = await import(path.join(tmp, 'tell.js'));
  const V = await import(path.join(tmp, 'advice.js'));

  const tasks = [
    { id: 'late', title: 'Renew gym', status: 'open', list: 'task', due: add(-3), cr: ms(-10) },
    { id: 'snz', title: 'Fix bike', status: 'open', list: 'task', due: T, snoozes: 4, cr: ms(-20) },
    { id: 'today', title: 'Pay card', status: 'open', list: 'task', due: T, time: '18:00', cr: ms(-2) },
    { id: 'pri', title: 'Write CV', status: 'open', list: 'task', due: '', pri: 1, priDate: T, cr: ms(-1) },
    { id: 'wait', title: 'Visa letter from HR', status: 'open', list: 'wait', due: '', cr: ms(-12) },
    { id: 'call', title: 'Call bank', status: 'open', list: 'call', due: add(-5), cr: ms(-6) },
    { id: 'later', title: 'Plan holiday', status: 'open', list: 'task', due: add(20), cr: ms(-1) },
    { id: 'done', title: 'Old', status: 'done', list: 'task', due: add(-1), cr: ms(-3) }
  ];
  const data = {
    tasks,
    checkins: [{ id: add(-4) }],
    docs: [{ id: 'v1', kind: 'Passport', st: { key: 'expiring', label: 'Expires in 40d', days: 40 } }, { id: 'v2', kind: 'Licence', st: { key: 'valid', label: 'Valid', days: 300 } }],
    dates: [{ key: 'p1:bd', label: 'Sister’s birthday', kind: 'birthday', next: add(3), in: 3, href: '#/family/p1' }],
    people: [{ id: 'p1', name: 'Sister', gifts: [] }],
    contacts: [{ id: 'p2', name: 'Friend', over: 4 }],
    trip: { id: 'tr', title: 'Home leave', depart: add(5), packLeft: 6 },
    goals: [{ id: 'g', title: 'Run 5 km', quarter: T.slice(0, 4) + '-Q' + (Math.floor((+T.slice(5, 7) - 1) / 3) + 1), main: true, progress: 40, up: ms(-20) }],
    notes: [{ id: 'n1', type: 'decision', title: 'Move savings', review: add(-1) }],
    listOpen: 4, listTop: ['Rice', 'Eggs'],
    wallet: { any: true, name: 'December salary', received: true, line: '$420 left' },
    advice: [{ key: 'pace', tone: 'warn', urgent: true, title: 'Money runs out around 24 Dec', text: 'x' }],
    lastBackup: add(-9)
  };

  t('top 3: set priority kept, suggestions ranked by overdue, snoozes, today', () => {
    const s = A.suggestTop3(tasks, T).map(x => x.id);
    assert.deepStrictEqual(s, ['call', 'snz', 'late'], 'call 5d late (16) > snoozed 4x due today (12) > 3d late (9)');
    const b = A.brief(data, T);
    assert.deepStrictEqual(b.top.map(x => x.id), ['pri']);
    assert.strictEqual(b.suggested.length, 2, 'only fills up to 3');
  });

  t('brief sections in order, nothing done or later', () => {
    const b = A.brief(data, T);
    assert.deepStrictEqual(b.sections.map(s => s.key), ['overdue', 'today', 'waiting', 'docs', 'family', 'trip', 'wallet', 'goal', 'list']);
    assert.deepStrictEqual(b.sections[0].items.map(i => i.taskId), ['call', 'late']);
    assert.deepStrictEqual(b.sections[1].items.map(i => i.taskId), ['today', 'snz'], 'timed first');
    assert.ok(!JSON.stringify(b).includes('Plan holiday'));
    assert.strictEqual(b.sections[3].items.length, 1, 'valid documents are not shown');
    assert.strictEqual(b.counts.overdue, 2);
    assert.ok(b.lines[0].text.indexOf('2 overdue') === 0);
  });

  t('brief never shows a vault document name, only its kind', () => {
    const b = A.brief({ docs: [{ id: 'v', kind: 'Passport', name: 'SECRET-NO-123', st: { key: 'expired', label: 'Expired 2d ago', days: -2 } }] }, T);
    assert.ok(!JSON.stringify(b).includes('SECRET'));
  });

  t('nudges: every rule fires, most urgent first', () => {
    const nd = A.nudges(data, T), keys = nd.map(x => x.key.split(':')[0]);
    ['snz', 'wait', 'call', 'gift', 'pack', 'doc', 'ci', 'goal', 'dec', 'bk', 'adv'].forEach(k => assert.ok(keys.indexOf(k) >= 0, 'missing ' + k + ' in ' + keys));
    const rank = { bad: 0, warn: 1, info: 2 };
    for (let i = 1; i < nd.length; i++) assert.ok(rank[nd[i - 1].tone] <= rank[nd[i].tone]);
  });

  t('nudges: dismissed for today stay hidden; gift idea silences birthday', () => {
    const nd = A.nudges(Object.assign({}, data, { dismissed: { 'wait:wait': 1 }, people: [{ id: 'p1', gifts: [{ t: 'Book', s: 'idea' }] }] }), T);
    assert.ok(!nd.some(x => x.key === 'wait:wait'));
    assert.ok(!nd.some(x => x.key.indexOf('gift:') === 0));
  });

  t('empty data: one calm line, backup nudge only', () => {
    const b = A.brief({}, T);
    assert.strictEqual(b.sections.length, 0);
    assert.strictEqual(b.lines.length, 1);
    assert.deepStrictEqual(b.nudges.map(x => x.key.split(':')[0]), ['bk']);
  });

  t('brief text: plain and Notion markdown', () => {
    const b = A.brief(data, T), plain = A.briefText(b), md = A.briefText(b, true);
    assert.ok(plain.indexOf('Brief · ') === 0);
    assert.ok(/^## \d\d [A-Z][a-z]{2} \d{4}\n/.test(md));
    assert.ok(md.includes('### Top 3') && md.includes('- [ ] Write CV'));
    assert.ok(!/\n\n\n/.test(plain));
  });

  const ctx = { cats: { mv: [], lk: [] }, accounts: [{ id: 'a1', name: 'BML', c: 'USD' }, { id: 'a2', name: 'Cash', c: 'MVR' }] };
  const R = s => L.route(s, ctx);
  t('tell: wallet lines', () => {
    let r = R('spent 250 mvr lunch');
    assert.strictEqual(r.kind, 'money'); assert.deepStrictEqual([r.entry.t, r.entry.a, r.entry.c, r.entry.k, r.entry.n], ['mv', 250, 'MVR', 'food', 'Lunch']);
    r = R('paid $40 phone'); assert.deepStrictEqual([r.entry.t, r.entry.a, r.entry.c, r.entry.k], ['mv', 40, 'USD', 'phone']);
    r = R('sent 300 usd home'); assert.deepStrictEqual([r.entry.t, r.entry.a, r.entry.c], ['send', 300, 'USD']);
    r = R('rent 45,000 rs'); assert.deepStrictEqual([r.entry.t, r.entry.a, r.entry.c, r.entry.k], ['lk', 45000, 'LKR', 'house']);
    r = R('saved 20000 lkr'); assert.deepStrictEqual([r.entry.t, r.entry.k], ['lk', 'savings']);
    r = R('saved 100 usd'); assert.deepStrictEqual([r.entry.t, r.entry.k, r.entry.c], ['send', 'savings', 'USD']);
    r = R('sent 50000 rs to amma'); assert.deepStrictEqual([r.entry.t, r.entry.c], ['send', 'LKR']);
    r = R('family 10000 rs mother'); assert.deepStrictEqual([r.entry.t, r.entry.k, r.entry.sub], ['lk', 'family', 'mother']);
    r = R('spent 120 on coffee from cash'); assert.deepStrictEqual([r.entry.c, r.entry.k, r.entry.acct], ['MVR', 'food', 'a2']);
    r = R('paid $30 data from bml'); assert.strictEqual(r.entry.acct, 'a1'); assert.ok(!/bml/i.test(r.entry.n));
  });
  t('tell: check list lines', () => {
    const r = R('buy rice 5kg x2, eggs and milk !');
    assert.strictEqual(r.kind, 'list'); assert.deepStrictEqual(r.items, ['rice 5kg x2', 'eggs', 'milk !']);
    assert.strictEqual(R('list: soap; bread').items.length, 2);
  });
  t('tell: notes, ideas, lessons, decisions', () => {
    let r = R('idea: sell plant cuttings online. Start small');
    assert.deepStrictEqual([r.kind, r.note.type, r.note.title], ['note', 'idea', 'Sell plant cuttings online']);
    r = R('decided to keep the old phone because it still works');
    assert.deepStrictEqual([r.note.type, r.note.body, r.note.reason], ['decision', 'Keep the old phone', 'It still works']);
    assert.strictEqual(R('lesson: check tide times first').note.type, 'lesson');
  });
  t('tell: everything else is a task (Quick Capture words kept)', () => {
    let r = R('call bank fri 7pm @call');
    assert.deepStrictEqual([r.kind, r.task.list, r.task.time], ['task', 'call', '19:00']);
    r = R('pay electricity bill tmrw'); assert.strictEqual(r.kind, 'task', 'money verb without an amount is a task');
    r = R('meet at 12 dec'); assert.strictEqual(r.kind, 'task', 'a date number is not money');
    assert.strictEqual(L.route('', ctx), null);
  });
  t('tell: forcing a kind', () => {
    assert.strictEqual(L.route('rice, eggs', ctx, 'list').items.length, 2);
    assert.strictEqual(L.route('buy milk', ctx, 'task').kind, 'task');
    assert.strictEqual(L.route('think about Q2', ctx, 'note').note.type, 'note');
    assert.strictEqual(L.route('250 lunch', ctx, 'money').entry.k, 'food');
  });

  const ym = T.slice(0, 7), day = +T.slice(8, 10);
  const st = (o) => Object.assign({ salUsd: 1000, sal: 330000, leftUsd: 500, mvEq: 300, mvCat: { food: { eq: 200 }, phone: { eq: 50 } }, remUsd: 400, lkSaved: 0 }, o);
  t('advice: salary not received after the 5th', () => {
    const a = V.advise({ today: ym + '-09', received: false, cur: {}, prev: [] });
    assert.strictEqual(a[0].key, 'salary'); assert.ok(a[0].urgent);
    assert.strictEqual(V.advise({ today: ym + '-03', received: false, cur: {}, prev: [] }).length, 0);
  });
  t('advice: pace, category spike, savings, sent home', () => {
    const a = V.advise({ today: ym + '-10', received: true, cur: st({ leftUsd: 100, mvEq: 300 }), prev: [st({ mvCat: { food: { eq: 100 } }, lkSaved: 33000 }), st({ mvCat: { food: { eq: 120 } }, lkSaved: 33000 })], cats: { food: 'Food' } });
    const by = k => a.find(x => x.key === k);
    assert.ok(by('pace').urgent && /runs out around 13/.test(by('pace').title), by('pace').title);
    assert.ok(/Food up 82%/.test(by('cat:food').title), by('cat:food').title);
    assert.ok(!by('cat:phone'), 'phone has no history so no spike');
    assert.strictEqual(by('home').title, 'Sent home 40% of salary');
    assert.ok(!by('save'), 'no savings nudge before the 20th');
    const late = V.advise({ today: ym + '-26', received: true, cur: st({ leftUsd: 9000 }), prev: [st({ lkSaved: 33000 })] });
    assert.ok(/You usually save 10%/.test(late.find(x => x.key === 'save').text));
    assert.strictEqual(late.find(x => x.key === 'pace').tone, 'ok');
  });
  t('advice: loans payoff and stale rates', () => {
    const a = V.advise({ today: T, received: true, cur: st({}), prev: [], ratesUpdated: add(-45), loans: [
      { id: 'l1', name: 'Phone loan', c: 'USD', rem: 300, owe: true, paid: [{ a: 50, d: add(-20) }, { a: 50, d: add(-50) }, { a: 50, d: add(-80) }] },
      { id: 'l2', name: 'Friend', c: 'MVR', rem: 1000, owe: true, paid: [{ a: 500, d: add(-200) }] },
      { id: 'l3', name: 'Lent', c: 'MVR', rem: 500, owe: false, paid: [] }] });
    const d = new Date(); d.setMonth(d.getMonth() + 6);
    assert.ok(a.find(x => x.key === 'loan:l1').title.indexOf(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()]) > 0);
    assert.ok(/no payment in 3 months/.test(a.find(x => x.key === 'loan:l2').title));
    assert.ok(!a.some(x => x.key === 'loan:l3'), 'money owed to you is not a payoff');
    assert.ok(/45 days old/.test(a.find(x => x.key === 'rates').title));
  });
  t('accounts: set balance keeps history, change, totals, stale check', () => {
    let a = { id: 'a1', name: 'Maldives bank', c: 'USD' };
    a = V.setBalance(a, 1000, add(-40));
    assert.strictEqual(V.changeOf(a), null);
    a = V.setBalance(a, 1250.5, T);
    assert.deepStrictEqual([a.bal, a.on, a.hist.length, a.hist[0].bal], [1250.5, T, 1, 1000]);
    assert.strictEqual(V.changeOf(a), 250.5);
    for (let i = 0; i < 20; i++) a = V.setBalance(a, i, T);
    assert.strictEqual(a.hist.length, 12);
    const tot = V.accountsTotal([{ c: 'USD', bal: 100 }, { c: 'MVR', bal: 1542 }, { c: 'LKR', bal: 5000 }, { c: 'LKR', bal: 9e9, archived: true }], { USD: 300, MVR: 19.5, LKR: 1 });
    assert.deepStrictEqual(tot, { lkr: 30000 + 30069 + 5000, usd: Math.round(65069 / 300) });
    assert.strictEqual(V.daysSinceCheck([], T), null);
    assert.strictEqual(V.daysSinceCheck([{ on: add(-45) }, { on: add(-3) }], T), 3);
    assert.strictEqual(V.daysSinceCheck([{ c: 'MVR' }], T), 999);
    const nn = A.nudges({ tasks: [], acctDays: 45, lastBackup: T, checkins: [{ id: T }] }, T);
    assert.ok(nn.some(x => /^acct:/.test(x.key) && /45 days/.test(x.sub)));
    assert.ok(!A.nudges({ tasks: [], acctDays: 5, lastBackup: T }, T).some(x => /^acct:/.test(x.key)));
  });

  console.log(fail ? fail + ' FAILED' : 'ALL PASSED · ' + n + ' tests');
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})();
