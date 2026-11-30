/* Offline smoke test. Run from the repo root:
     python3 -m http.server 8765 &   then   NODE_PATH=$(npm root -g) node tests/smoke.cjs
   Uses Playwright Chromium. Screenshots go to tests/shots/ (git-ignored). */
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
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.goto(BASE);
  await page.waitForSelector('.dash');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); await page.waitForSelector('.dash');
  ok(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker controls the page');

  /* parser checks in the real browser */
  const P = await page.evaluate(async () => {
    const { parseCapture } = await import('./js/capture.js');
    const { today, addDays } = await import('./js/util.js');
    const t = today();
    const a = parseCapture('Call mum tmrw 7pm @call');
    const b = parseCapture('pay rent every month #home !');
    const c = parseCapture('waiting on cargo receipt 12/12');
    const d = parseCapture('dentist in 3 days at 4');
    return { a, b, c, d, t, tm: addDays(t, 1), d3: addDays(t, 3) };
  });
  ok(P.a.title === 'Call mum' && P.a.list === 'call' && P.a.due === P.tm && P.a.time === '19:00', 'parse: call tmrw 7pm');
  ok(P.b.recur && P.b.recur.f === 'm' && P.b.tags[0] === 'home' && P.b.pri && P.b.title === 'Pay rent', 'parse: recur, tag, priority');
  ok(P.c.list === 'wait' && /-12-12$/.test(P.c.due), 'parse: waiting + 12/12');
  ok(P.d.due === P.d3 && P.d.time === '16:00' && P.d.title === 'Dentist', 'parse: in 3 days at 4');

  /* go offline and reload: app must still render */
  await ctx.setOffline(true);
  await page.reload(); await page.waitForSelector('.dash');
  ok(true, 'offline reload renders Home');
  const fontOk = await page.evaluate(async () => { await document.fonts.ready; return document.fonts.check('600 16px Poppins'); });
  ok(fontOk, 'Poppins loads offline');

  /* capture from the + button */
  await page.click('#navCap'); await page.fill('#capIn', 'Call mum tmrw 7pm @call'); await page.click('#capForm button[type=submit]');
  await page.waitForSelector('#toast:has-text("Added")');
  await page.goto(BASE + '#/tasks/calls'); await page.waitForSelector('.tabs-x');
  ok(await page.locator('.trow:has-text("Call mum")').count() === 1, 'captured call appears in Calls');
  ok((await page.locator('.trow:has-text("Call mum") small').innerText()).indexOf('Tomorrow') >= 0, 'call is due tomorrow');

  /* add tasks via capture sheet (nav button) */
  const cap = async txt => { await page.click('#navCap'); await page.fill('#capIn', txt); await page.click('#capForm button[type=submit]'); await page.waitForTimeout(150); };
  await cap('Water plants today every day');
  await cap('Task A today'); await cap('Task B today'); await cap('Task C today'); await cap('Task D today');
  await page.goto(BASE + '#/tasks/today'); await page.waitForSelector('.trow:has-text("Water plants")');

  /* complete recurring with Undo, then complete for real */
  const row = page.locator('.trow:has-text("Water plants")').first();
  await row.locator('.tick').click();
  await page.waitForSelector('#toast:has-text("Done")');
  ok((await page.innerText('#toast')).indexOf('next one') >= 0, 'recurring completion spawns next');
  await page.click('#toast button');
  await page.waitForTimeout(200);
  const afterUndo = await page.evaluate(async () => { const { all } = await import('./js/db.js'); return (await all('tasks')).filter(t => t.title === 'Water plants').map(t => t.status); });
  ok(afterUndo.length === 1 && afterUndo[0] === 'open', 'Undo restores task and removes spawned copy');
  await page.locator('.trow:has-text("Water plants") .tick').first().click();
  await page.waitForTimeout(200);
  const rec = await page.evaluate(async () => { const { all } = await import('./js/db.js'); return (await all('tasks')).filter(t => t.title === 'Water plants').map(t => t.status + ':' + t.due).sort(); });
  ok(rec.length === 2 && rec.some(s => s.indexOf('open:') === 0), 'next occurrence exists after real completion');

  /* snooze via edit sheet */
  await page.click('.trow:has-text("Task D") .tmain');
  await page.click('[data-sn="tomorrow"]');
  await page.waitForTimeout(200);
  const dDue = await page.evaluate(async () => { const { all } = await import('./js/db.js'); const { addDays, today } = await import('./js/util.js'); return (await all('tasks')).find(t => t.title === 'Task D').due === addDays(today(), 1); });
  ok(dDue, 'snooze moves task to tomorrow');

  /* priorities: 3 then swap prompt */
  for (const n of ['A', 'B', 'C']) {
    await page.goto(BASE + '#/tasks/today'); await page.waitForSelector('.trow');
    await page.click('.trow:has-text("Task ' + n + '") .tmain'); await page.click('#tPri'); await page.waitForTimeout(150);
  }
  await page.goto(BASE + '#/tasks/upcoming'); await page.waitForSelector('.trow:has-text("Task D")');
  await page.click('.trow:has-text("Task D") .tmain'); await page.click('#tPri');
  await page.waitForSelector('[data-swap]');
  ok(await page.locator('[data-swap]').count() === 3, '4th priority asks which to swap');
  await page.locator('[data-swap]').first().click(); await page.waitForTimeout(200);
  await page.goto(BASE + '#/home'); await page.waitForSelector('.dash');
  ok((await page.innerText('.note .pill-d')).indexOf('left today') >= 0, 'Home Today card shows tasks left');
  ok(await page.locator('.cl, .note, .wallet').count() === 3 && await page.locator('.docs, .pill-o').count() === 0, 'Home has Check list, Today and Wallet only');
  await page.screenshot({ path: SHOTS + '/home-375.png' });
  await page.evaluate(() => { const g = document.getElementById('pager'); g.scrollLeft = g.clientWidth; }); await page.waitForTimeout(500);
  ok(await page.evaluate(() => location.hash) === '#/apps', 'swiping left opens the Apps page');
  ok(await page.locator('.app-t').count() === 8, 'Apps page has 8 module tiles');

  /* check-in (now in Tasks › Today) */
  await page.goto(BASE + '#/tasks/today'); await page.waitForSelector('[data-energy]');
  await page.click('[data-energy="4"]'); await page.waitForTimeout(150);
  ok(await page.locator('[data-energy="4"][aria-pressed=true]').count() === 1, 'energy check-in saves');
  await page.screenshot({ path: SHOTS + '/home-375.png', fullPage: true });

  /* search */
  await page.goto(BASE + '#/search'); await page.fill('#q', 'mum'); await page.waitForTimeout(300);
  ok(await page.locator('#res .pick:has-text("Call mum")').count() === 1, 'search finds the task');
  await page.screenshot({ path: SHOTS + '/search-375.png' });

  /* backup → wipe → restore */
  await page.goto(BASE + '#/more/backup'); await page.waitForSelector('#bSave');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bSave')]);
  const file = SHOTS + '/backup.json'; await dl.saveAs(file);
  const before = await page.evaluate(async () => { const { db } = await import('./js/db.js'); return db.tasks.count(); });
  await page.evaluate(async () => { const { db } = await import('./js/db.js'); await db.tasks.clear(); await db.checkins.clear(); });
  page.once('filechooser', fc => fc.setFiles(file));
  await page.click('#bLoad');
  await page.waitForSelector('#dlgWrap:not([hidden])'); await page.click('#dlg [data-y]'); await page.waitForTimeout(300);
  const after = await page.evaluate(async () => { const { db } = await import('./js/db.js'); return db.tasks.count(); });
  ok(before > 0 && after === before, 'restore brings back all ' + before + ' tasks');
  const lb = await page.evaluate(async () => { const { getSetting } = await import('./js/db.js'); return getSetting('lastBackup', ''); });
  ok(!!lb, 'last backup date recorded');

  /* screenshots */
  await page.goto(BASE + '#/tasks/today'); await page.waitForSelector('.tabs-x'); await page.screenshot({ path: SHOTS + '/tasks-375.png', fullPage: true });
  await page.click('#navCap'); await page.fill('#capIn', 'Pay phone bill fri 5pm #bills !'); await page.waitForTimeout(100); await page.screenshot({ path: SHOTS + '/capture-375.png' });
  await page.keyboard.press('Escape');
  await page.goto(BASE + '#/more'); await page.waitForSelector('.pick'); await page.screenshot({ path: SHOTS + '/more-375.png', fullPage: true });

  /* rules */
  ok(await page.evaluate(() => Array.prototype.some.call(document.querySelectorAll('*'), el => { const s = getComputedStyle(el); return (s.backdropFilter && s.backdropFilter !== 'none') || (s.webkitBackdropFilter && s.webkitBackdropFilter !== 'none'); })) === false, 'no element uses backdrop-filter');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));

  /* 390 wide */
  const p2 = await ctx.newPage(); await p2.setViewportSize({ width: 390, height: 844 });
  await p2.goto(BASE); await p2.waitForSelector('.dash'); await p2.screenshot({ path: SHOTS + '/home-390.png', fullPage: true });

  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
