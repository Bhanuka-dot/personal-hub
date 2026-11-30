/* Wallet test. Made-up numbers only. Run with the server up:
     NODE_PATH=$(npm root -g) node tests/wallet.cjs */
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8765/';
const SHOTS = __dirname + '/shots';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, deviceScaleFactor: 1, acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const W = (src, a) => page.evaluate(async ([src, a]) => { const W = await import('./js/wallet.js'); const d = await import('./js/db.js'); return (new Function('W', 'd', 'a', 'return (async()=>{' + src + '})()'))(W, d, a); }, [src, a]);

  await page.goto(BASE); await page.waitForSelector('.dash');
  await ctx.setOffline(true);
  const M = await W('return W.curMonth()');

  /* salary through the UI */
  await page.goto(BASE + '#/wallet'); await page.waitForSelector('[data-received]');
  await page.click('[data-received]'); await page.fill('#sBase', '1000'); await page.fill('#sSc', '400');
  ok(await page.inputValue('#sSu') === '200' && +(await page.inputValue('#sSm')) > 0, 'service charge splits 50/50');
  await page.fill('#sSm', '3000'); await page.click('#sSave'); await page.waitForTimeout(300);

  /* one expense through the keypad */
  await page.click('#wAdd'); await page.click('[data-r="mv"]'); await page.waitForSelector('.keypad');
  await page.click('#aCur [data-v="USD"]'); for (const k of ['5', '0']) await page.click('.key[data-key="' + k + '"]');
  await page.click('[data-k="food"]'); await page.fill('#aNote', 'Test lunch'); await page.click('#aSave'); await page.waitForTimeout(300);
  ok(await W('return W.S.entries.length') === 1, 'keypad expense saved');

  /* the rest via the model */
  await W(`const t = W.today(), pm = W.curMonth();
    await W.putEntry({ t: 'mv', a: 300, c: 'MVR', r: W.mvrRate(), k: 'phone', d: t, pm, n: 'Test data' });
    await W.putEntry({ t: 'send', a: 400, c: 'USD', r: 330, k: '', via: 'Bank', d: t, pm });
    await W.putEntry({ t: 'lk', a: 50000, c: 'LKR', r: 1, k: 'house', d: t, pm });
    await W.putEntry({ t: 'lk', a: 10000, c: 'LKR', r: 1, k: 'savings', d: t, pm });`);
  let st = await W('const s = W.monthStats(W.curMonth()); return [s.usdBal, s.mvrBal, s.remLkr, s.lkSpent, s.lkSaved, s.lkBal]');
  ok(JSON.stringify(st) === JSON.stringify([750, 2700, 132000, 50000, 10000, 72000]), 'balances match hand maths ' + JSON.stringify(st));

  /* loan + linked payment */
  await page.goto(BASE + '#/wallet/loans'); await page.waitForSelector('#wAdd'); await page.click('#wAdd');
  await page.fill('#lParty', 'Test payroll'); await page.fill('#lAmt', '500'); await page.click('#lCur [data-v="USD"]'); await page.click('#lF button[type=submit]'); await page.waitForTimeout(300);
  await page.goto(BASE + '#/wallet'); await page.waitForSelector('#wAdd');
  await page.click('#wAdd'); await page.click('[data-r="mv"]'); await page.click('#aCur [data-v="USD"]');
  for (const k of ['1', '0', '0']) await page.click('.key[data-key="' + k + '"]');
  await page.click('[data-k="loans"]'); await page.waitForSelector('[data-loanpick]');
  ok(await page.locator('[data-loanpick][aria-pressed="true"]').count() === 1, 'only open loan is pre-selected');
  await page.click('#aSave'); await page.waitForTimeout(300);
  ok(await W('const l = W.loansList()[0]; return W.remOf(l)') === 400, 'linked expense pays the loan down to 400');
  ok(await W('return W.monthStats(W.curMonth()).usdBal') === 650, 'loan payment also leaves the USD balance');
  await page.goto(BASE + '#/wallet'); await page.waitForSelector('.bal');
  await page.screenshot({ path: SHOTS + '/wallet-393.png', fullPage: true });

  /* rates are editable */
  await page.click('#wSet'); await page.fill('#rUsd', '333.5'); await page.click('#rF button[type=submit]'); await page.waitForTimeout(200);
  ok(await W('return W.usdRate()') === 333.5, 'rate edited by hand');

  /* Home Wallet tile */
  await page.goto(BASE + '#/home'); await page.waitForSelector('.wallet');
  ok((await page.innerText('.wallet')).indexOf('$650') >= 0, 'Home Wallet tile shows USD left');

  /* CSV export → wipe → import gives the same totals */
  const csv = await W('return W.buildCsv()');
  ok(csv.split('\n')[0].indexOf('date,paid_from_salary,region,type,category') === 0, 'CSV has Finance Hub columns');
  const before = await W('const s = W.monthStats(W.curMonth()); return JSON.stringify([s.usdBal, s.mvrBal, s.remLkr, s.lkSpent, s.lkSaved])');
  await W('await d.db.money.clear(); await W.loadWallet();');
  const n = await page.evaluate(async t => { const v = await import('./views/wallet.js'); return v.importCsv(t); }, csv);
  const after = await W('await W.loadWallet(); const s = W.monthStats(W.curMonth()); return JSON.stringify([s.usdBal, s.mvrBal, s.remLkr, s.lkSpent, s.lkSaved])');
  ok(n === 7 && before === after, 'CSV round trip keeps totals (' + n + ' rows) ' + after);
  const again = await page.evaluate(async t => { const v = await import('./views/wallet.js'); return v.importCsv(t); }, csv);
  ok(again === 0, 'importing the same CSV twice adds nothing');

  /* search */
  await page.goto(BASE + '#/search'); await page.fill('#q', 'test lunch'); await page.waitForTimeout(300);
  ok((await page.innerText('#res')).toLowerCase().indexOf('wallet') >= 0, 'search finds wallet entries');

  /* backup round trip */
  await page.goto(BASE + '#/more/backup'); await page.waitForSelector('#bSave');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bSave')]);
  const file = SHOTS + '/wallet-backup.json'; await dl.saveAs(file);
  await W('await d.db.money.clear(); await d.db.settings.delete("wallet");');
  page.once('filechooser', fc => fc.setFiles(file));
  await page.click('#bLoad'); await page.waitForSelector('#dlgWrap:not([hidden])'); await page.click('#dlg [data-y]'); await page.waitForTimeout(400);
  const rest = await W('await W.loadWallet(); const s = W.monthStats(W.curMonth()); return JSON.stringify([s.usdBal, s.mvrBal, s.remLkr, s.lkSpent, s.lkSaved]) + "|" + W.usdRate()');
  ok(rest === after + '|333.5', 'backup → wipe → restore keeps wallet and rates');

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
