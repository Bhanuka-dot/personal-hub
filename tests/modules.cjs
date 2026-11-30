/* Lists, Travel, Family & Home, Notes & Goals. Run with the server up:
     NODE_PATH=$(npm root -g) node tests/modules.cjs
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
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const E = (src, a) => page.evaluate(async ([src, a]) => { const d = await import('./js/db.js'); const u = await import('./js/util.js'); const f = await import('./views/family.js'); return (new Function('d', 'u', 'f', 'a', 'return (async()=>{' + src + '})()'))(d, u, f, a); }, [src, a]);
  const tasksWith = async txt => E('return (await d.all("tasks")).filter(t => t.title.indexOf(a) >= 0 && t.status === "open").length', txt);
  const go = async (h, sel) => { await page.goto(BASE + h); await page.waitForSelector(sel); };

  await go('', '.dash'); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForSelector('.dash');
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector('.dash');
  ok(true, 'offline start');

  /* Lists */
  /* an older named list from before the change gets merged into the one check list */
  await E('await d.put("lists", { name: "Old shop list", kind: "shop", items: [{ id: "o1", t: "Old open item", qty: "", pri: 0, done: false }, { id: "o2", t: "Old done item", qty: "", pri: 0, done: true }] });');
  await go('#/lists', '#iIn');
  ok(await page.locator('.trow:has-text("Old open item")').count() === 1 && await page.locator('.trow:has-text("Old done item")').count() === 0, 'old list: open lines moved into the check list');
  ok(await E('return (await d.all("lists")).filter(l => l.kind === "shop").length') === 0, 'old named lists removed');
  ok(await page.locator('#lMenu').count() === 0 && (await page.innerText('.top-t')).indexOf('Check list') >= 0, 'one plain check list, no list menu');
  await page.fill('#iIn', 'rice 5kg x2 !'); await page.press('#iIn', 'Enter'); await page.waitForSelector('.trow:has-text("Rice 5kg")');
  await page.fill('#iIn', 'milk'); await page.press('#iIn', 'Enter'); await page.waitForSelector('.trow:has-text("Milk")');
  const rice = await page.innerText('.trow:has-text("Rice 5kg") small');
  ok(rice.indexOf('× 2') >= 0 && rice.indexOf('Important') >= 0, 'item parsed: qty 2, important');
  await page.click('.trow:has-text("Milk") .tick'); await page.waitForSelector('.trow.is-done:has-text("Milk")');
  ok((await page.locator('.trow').last().innerText()).indexOf('Milk') >= 0, 'ticked item moves to the bottom');
  await page.click('#lClear'); await page.waitForTimeout(200);
  ok(await page.locator('.trow').count() === 2, 'remove ticked');
  await page.click('#toast button'); await page.waitForTimeout(200);
  ok(await page.locator('.trow').count() === 3, 'undo brings it back');
  await page.screenshot({ path: SHOTS + '/lists-375.png' });

  /* Travel */
  const d20 = await E('return u.addDays(u.today(), 20)'), d40 = await E('return u.addDays(u.today(), 40)');
  await go('#/travel', '#tNew'); await page.click('#tNew');
  await page.fill('#trD', 'Colombo'); await page.fill('#trA', d20); await page.fill('#trB', d40); await page.click('#trF button[type=submit]');
  await page.waitForSelector('#lgAdd');
  await page.click('#lgAdd'); await page.fill('#lgFr', 'MLE'); await page.fill('#lgTo', 'CMB'); await page.fill('#lgT', '10:30'); await page.fill('#lgR', 'UL102'); await page.click('#lgF button[type=submit]');
  await page.waitForSelector('[data-leg]');
  ok((await page.innerText('[data-leg]')).indexOf('MLE → CMB') >= 0, 'flight added');
  await page.click('#pkNew'); await page.waitForSelector('.pick:has-text("left to pack")');
  ok((await page.innerText('.pick:has-text("left to pack")')).indexOf('15 left') >= 0, 'packing list copied from template (15 items)');
  await page.click('#prAdd'); await page.click('#prGo'); await page.waitForTimeout(300);
  ok(await tasksWith('· Home leave') === 7, '7 preparation tasks added');
  await page.click('#prAdd'); await page.waitForSelector('#toast:has-text("already added")');
  ok(true, 'prep tasks not duplicated');
  await page.screenshot({ path: SHOTS + '/trip-375.png', fullPage: true });

  /* Family */
  const bday = await E('return "1960" + u.addDays(u.today(), 5).slice(4)');
  await go('#/family', '#pNew'); await page.click('#pNew');
  await page.fill('#pN', 'Test Mum'); await page.fill('#pR', 'Mother'); await page.fill('#pB', bday); await page.selectOption('#pE', '7'); await page.click('#pF button[type=submit]');
  await page.waitForSelector('#rqAdd');
  const age = +(await E('return u.addDays(u.today(), 5).slice(0,4)')) - 1960;
  ok(await tasksWith('Test Mum’s birthday (' + age + ')') === 1, 'birthday reminder task created (turns ' + age + ')');
  await E('await f.syncDateTasks(); await f.syncDateTasks();');
  ok(await tasksWith('Test Mum’s birthday') === 1, 'birthday task not duplicated');
  await page.click('#rqAdd'); await page.fill('#rqT', 'Send photos'); await page.click('#rqF button[type=submit]'); await page.waitForSelector('.trow:has-text("Send photos")');
  ok(await tasksWith('Test Mum: Send photos') === 1, 'request is a task');
  await page.click('#gAdd'); await page.fill('#gT', 'Scarf'); await page.click('#gF button[type=submit]'); await page.waitForSelector('[data-gift]');
  await page.click('[data-gift]'); await page.waitForTimeout(200);
  ok((await page.innerText('[data-gift]')) === 'Bought', 'gift status Idea → Bought');
  await E('const p = (await d.all("people"))[0]; await d.patch("people", p.id, { last: u.addDays(u.today(), -10) });');
  await page.screenshot({ path: SHOTS + '/person-375.png', fullPage: true });

  /* Notes */
  await go('#/notes', '#nNew'); await page.click('#nNew');
  await page.click('#nT [data-v="snippet"]'); await page.fill('#nTi', 'Home address'); await page.fill('#nB', 'Test address line 1'); await page.click('#nF button[type=submit]');
  await page.waitForSelector('#nCp');
  await go('#/notes', '#nNew'); await page.click('#nNew');
  await page.click('#nT [data-v="decision"]'); await page.fill('#nTi', 'Test new phone'); await page.fill('#nB', 'Buy next month'); await page.fill('#nRe', 'Battery is weak');
  await page.fill('#nRv', await E('return u.addDays(u.today(), 30)')); await page.click('#nF button[type=submit]'); await page.waitForSelector('#nCp');
  ok(await tasksWith('Review decision: Test new phone') === 1, 'decision review task');
  await go('#/notes', '#nNew');
  ok(await page.locator('[data-copy]').count() === 1, 'snippet has a quick-copy button');
  await page.click('[data-f="decision"]'); await page.waitForTimeout(200);
  ok(await page.locator('.vrow').count() === 1 && (await page.innerText('.vrow')).indexOf('Test new phone') >= 0, 'filter shows decisions only');
  await page.click('[data-f="all"]'); await page.waitForTimeout(150);
  await page.screenshot({ path: SHOTS + '/notes-375.png' });

  /* Goals */
  await go('#/goals', '[data-new]'); await page.click('[data-new="1"]'); await page.fill('#goT', 'Test goal: run 5 km'); await page.click('#goF button[type=submit]');
  await page.waitForSelector('[data-act]'); await page.click('[data-pg$=":10"]'); await page.waitForTimeout(200);
  ok((await page.innerText('.prog b')) === '10%', 'goal progress');
  await page.click('[data-act]'); await page.fill('#gaT', 'Buy running shoes'); await page.click('#gaF button[type=submit]'); await page.waitForSelector('.trow:has-text("Buy running shoes")');
  ok(await tasksWith('Buy running shoes') === 1, 'next action is a task');
  await page.screenshot({ path: SHOTS + '/goals-375.png', fullPage: true });

  /* Home */
  await go('#/home', '.dash');
  const home = await page.innerText('#view');
  ok(home.indexOf('Home leave in 20 days') >= 0, 'Apps tile shows travel countdown');
  await page.goto(BASE + '#/tasks/upcoming'); await page.waitForSelector('.tabs-x'); ok((await page.innerText('#view')).indexOf('Test Mum') >= 0, 'birthday reminder shows in Upcoming');
  await page.goto(BASE + '#/family'); await page.waitForSelector('#pNew');
  ok(await page.locator('.card:has-text("Keep in touch") [data-touch]').count() === 1, 'Family keep-in-touch');
  await page.click('[data-touch]'); await page.waitForTimeout(300);
  ok(await page.locator('.card:has-text("Keep in touch")').count() === 0, 'Done clears keep-in-touch');
  await page.screenshot({ path: SHOTS + '/home-full-375.png', fullPage: true });

  /* Search */
  await go('#/search', '#q');
  for (const [q, label] of [['rice', 'Lists'], ['test mum', 'Family'], ['address', 'Notes'], ['ul102', 'Travel'], ['run 5', 'Goals']]) {
    await page.fill('#q', q); await page.waitForTimeout(250);
    ok((await page.innerText('#res')).toLowerCase().indexOf(label.toLowerCase()) >= 0, 'search "' + q + '" → ' + label);
  }

  /* Backup round trip */
  const before = await E('const o = {}; for (const t of ["lists","trips","people","notes","goals","tasks"]) o[t] = (await d.all(t)).length; return JSON.stringify(o)');
  await go('#/more/backup', '#bSave');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bSave')]);
  const file = SHOTS + '/modules-backup.json'; await dl.saveAs(file);
  await E('for (const t of d.TABLES) await d.db[t].clear();');
  page.once('filechooser', fc => fc.setFiles(file));
  await page.click('#bLoad'); await page.waitForSelector('#dlgWrap:not([hidden])'); await page.click('#dlg [data-y]'); await page.waitForTimeout(500);
  const after = await E('const o = {}; for (const t of ["lists","trips","people","notes","goals","tasks"]) o[t] = (await d.all(t)).length; return JSON.stringify(o)');
  ok(before === after, 'backup → wipe → restore keeps every module ' + after);

  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
