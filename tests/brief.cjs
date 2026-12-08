/* Phase 6: Tell box, Brief on Home, nudges, Wallet accounts and advice. Run with the server up:
     NODE_PATH=$(npm root -g) node tests/brief.cjs
   Made-up test data only. Screenshots in tests/shots/. */
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:8765/';
const SHOTS = __dirname + '/shots';
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 375, height: 667 }, deviceScaleFactor: 1, acceptDownloads: true });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE.replace(/\/$/, '') });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const E = (src, a) => page.evaluate(async ([src, a]) => { const d = await import('./js/db.js'); const u = await import('./js/util.js'); return (new Function('d', 'u', 'a', 'return (async () => {' + src + '})()'))(d, u, a); }, [src, a]);
  const go = async (h, sel) => { await page.goto(BASE + h); await page.waitForSelector(sel); };
  const tell = async (txt, kind) => {
    await page.click('#navCap'); await page.fill('#capIn', txt); await page.waitForTimeout(120);
    if (kind) await page.click('#capKind [data-k="' + kind + '"]');
    await page.click('#capGo'); await page.waitForTimeout(250);
  };

  await go('', '.dash'); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForSelector('.dash');
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector('.dash');
  ok(true, 'offline start');
  ok(await page.locator('.brief-card').count() === 1, 'Home shows the Brief card first');

  /* ---------- Tell box ---------- */
  await page.click('#navCap'); await page.fill('#capIn', 'spent 250 mvr lunch'); await page.waitForTimeout(150);
  ok((await page.getAttribute('#capKind [data-k="money"]', 'aria-pressed')) === 'true', 'Tell: money detected');
  ok((await page.innerText('#capGo')).indexOf('Wallet') >= 0 && (await page.locator('#capCats [data-cat="food"][aria-pressed="true"]').count()) === 1, 'Tell: Food picked from "lunch"');
  await page.screenshot({ path: SHOTS + '/tell-money-375.png' });
  await page.click('#capGo'); await page.waitForTimeout(250);
  let money = await E('return (await d.all("money")).filter(r => r.wk === "e")');
  ok(money.length === 1 && money[0].a === 250 && money[0].c === 'MVR' && money[0].k === 'food' && money[0].t === 'mv' && money[0].n === 'Lunch', 'Tell: wallet entry saved like the Wallet form');
  await page.click('#toast button'); await page.waitForTimeout(200);
  ok((await E('return (await d.all("money")).filter(r => r.wk === "e").length')) === 0, 'Tell: Undo removes the wallet entry');
  await tell('spent 250 mvr lunch');

  await page.click('#navCap'); await page.fill('#capIn', 'paid 90 mvr'); await page.waitForTimeout(120);
  await page.click('#capGo'); await page.waitForTimeout(150);
  ok(await page.locator('#capIn').count() === 1, 'Tell: no category → asks to pick one, nothing saved');
  await page.click('#capCats [data-cat="phone"]'); await page.click('#capGo'); await page.waitForTimeout(250);
  ok((await E('return (await d.all("money")).filter(r => r.k === "phone" && r.a === 90).length')) === 1, 'Tell: picked category saved');

  await tell('buy rice 5kg x2, eggs and milk !');
  const list = await E('return (await d.all("lists")).find(l => l.kind === "main").items');
  ok(list.length === 3 && list[0].qty === '2' && list[2].pri === 1, 'Tell: three check list lines with qty and important');
  await tell('idea: sell plant cuttings online');
  await tell('decided to keep the old phone because it still works');
  const notes = await E('return (await d.all("notes")).map(n => n.type + ":" + n.title + ":" + (n.reason || ""))');
  ok(notes.indexOf('idea:Sell plant cuttings online:') >= 0 && notes.indexOf('decision:Keep the old phone:It still works') >= 0, 'Tell: idea and decision notes');
  await tell('call bank fri 7pm @call');
  ok((await E('return (await d.all("tasks")).filter(t => t.list === "call" && t.time === "19:00").length')) === 1, 'Tell: everything else is a task (call)');
  await tell('rice and beans', 'note');
  ok((await E('return (await d.all("notes")).filter(n => n.title === "Rice and beans").length')) === 1, 'Tell: kind switch forces a note');

  /* ---------- Brief ---------- */
  await E(`
    const t = u.today(), old = Date.now() - 12 * 864e5;
    await d.put('tasks', { id: 'tw', title: 'Waiting on visa letter', list: 'wait', status: 'open', due: '', cr: old, tags: [] });
    await d.db.tasks.update('tw', { cr: old });
    await d.put('tasks', { id: 'tl', title: 'Renew gym card', list: 'task', status: 'open', due: u.addDays(t, -3), tags: [] });
    await d.put('tasks', { id: 'ts', title: 'Fix bike', list: 'task', status: 'open', due: t, snoozes: 4, tags: [] });
    await d.put('tasks', { id: 'tt', title: 'Pay card', list: 'task', status: 'open', due: t, time: '18:00', tags: [] });`);
  await go('#/home', '.brief-card'); await page.reload(); await page.waitForSelector('.brief-card');
  const card = (await page.innerText('.brief-card')).toLowerCase(); if (process.env.DBG) console.log(JSON.stringify(card));
  ok(card.indexOf('1 overdue') >= 0 && card.indexOf('suggested top 3') >= 0, 'Home card: overdue line and suggested top 3');
  await page.screenshot({ path: SHOTS + '/home-brief-375.png' });
  await page.click('.brief-card'); await page.waitForSelector('#bShare');
  ok(page.url().indexOf('#/brief') > 0, 'Brief opens from the card');
  const titles = await page.$$eval('.card h2', x => x.map(e => e.textContent.trim()));
  ok(titles[0].indexOf('Top 3') >= 0 && titles.some(x => x.indexOf('Worth a look') >= 0) && titles.indexOf('Overdue') >= 0, 'Brief: top 3, nudges, overdue');
  await page.screenshot({ path: SHOTS + '/brief-375.png', fullPage: true });

  await page.click('#bPick3'); await page.waitForTimeout(300);
  ok((await E('return (await d.all("tasks")).filter(t => t.pri && t.priDate === u.today()).length')) === 3, 'Pick these 3 sets three priorities');

  await go('#/brief', '#bShare');
  const chase = page.locator('.nudge[data-key="wait:tw"] [data-act="chase"]');
  ok(await chase.count() === 1, 'nudge: waiting 12 days → Chase');
  await chase.click(); await page.waitForTimeout(300);
  ok((await E('return (await d.all("tasks")).filter(t => t.list === "call" && t.title === "Chase: visa letter" && t.due === u.today()).length')) === 1, 'Chase adds a call for today');
  await go('#/brief', '#bShare');
  ok(await page.locator('.nudge[data-key="wait:tw"]').count() === 0, 'chased nudge stays hidden today');
  await page.click('.nudge[data-key="snz:ts"] [data-act="dismiss"]'); await page.waitForTimeout(200);
  await go('#/brief', '#bShare');
  ok(await page.locator('.nudge[data-key="snz:ts"]').count() === 0, '"Later" hides a nudge for today');

  await page.click('#bCopy'); await page.waitForTimeout(200);
  const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => ''));
  ok(/^## \d\d [A-Z][a-z]{2} \d{4}/.test(clip) && clip.indexOf('### Top 3') >= 0, 'Copy for Notion: dated markdown');

  /* ---------- Wallet: light accounts + advice ---------- */
  await go('#/wallet', '[data-presets]');
  await page.click('[data-presets]'); await page.waitForSelector('[data-acct]');
  ok((await page.locator('[data-acct]').count()) === 3, 'Accounts: presets add Cash, Maldives bank, Sri Lanka bank');
  await page.locator('[data-acct]').nth(1).click(); await page.fill('#acBal', '1,200'); await page.click('#acSave'); await page.waitForTimeout(300);
  const acc = await E('return (await d.all("money")).filter(r => r.wk === "a")');
  const mb = acc.find(a => a.name === 'Maldives bank');
  ok(mb && mb.bal === 1200 && mb.on === (await E('return u.today()')) && acc.length === 3, 'Accounts: balance typed and dated');
  ok((await E('return (await d.all("money")).filter(r => r.wk === "e").length')) === 2, 'Accounts: no spending entry created');
  ok((await page.innerText('.card:has-text("Accounts")')).indexOf('$1,200') >= 0, 'Accounts: card shows the balance');
  const advN = await page.evaluate(async () => { const W = await import('./js/wallet.js'); await W.loadWallet(); return W.walletAdvice().length; });
  await go('#/wallet', '.mnav').catch(e => console.log('ERR', errors.join(' / ')));
  ok((await page.locator('.card.advice').count()) === (advN ? 1 : 0) && (await page.locator('.card.advice .adv').count()) === Math.min(3, advN), 'Advice card shows top ' + Math.min(3, advN) + ' of ' + advN);
  await page.screenshot({ path: SHOTS + '/wallet-advice-accounts-375.png', fullPage: true });

  /* bell goes to the Brief */
  await go('#/home', '#bell'); await page.click('#bell'); await page.waitForSelector('#bShare');
  ok(true, 'bell opens the Brief');

  ok(await page.evaluate(() => Array.prototype.some.call(document.querySelectorAll('*'), e => getComputedStyle(e).backdropFilter && getComputedStyle(e).backdropFilter !== 'none')) === false, 'no backdrop-filter');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})();
