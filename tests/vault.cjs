/* Vault test (Phase 2). Run after starting the server:
     python3 -m http.server 8765 &   then   NODE_PATH=$(npm root -g) node tests/vault.cjs
   Uses only made-up test data. Screenshots go to tests/shots/. */
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
const BASE = process.env.BASE || 'http://localhost:8765/';
const SHOTS = __dirname + '/shots';
const PNG = path.join(__dirname, '..', 'icons', 'icon-512.png');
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
  const V = (fn, arg) => page.evaluate(async ([src, a]) => { const m = await import('./js/vault.js'); const d = await import('./js/db.js'); const u = await import('./js/util.js'); return (new Function('m', 'd', 'u', 'a', 'return (async()=>{' + src + '})()'))(m, d, u, a); }, [fn, arg]);
  const typePin = async pin => { for (const k of pin) await page.click('.pad [data-k="' + k + '"]'); };

  await page.goto(BASE + '#/vault'); await page.waitForSelector('#vStart');
  await ctx.setOffline(true);

  /* 1. setup */
  await page.click('#vStart');
  await typePin('258047'); await page.waitForSelector('h1:has-text("Repeat")'); await typePin('258047');
  await page.waitForSelector('.folder', { timeout: 20000 });
  ok(await page.locator('.strip:has-text("Save your recovery code")').count() === 1, 'setup opens the vault straight away, recovery code reminder shown');
  await page.goto(BASE + '#/vault/settings'); await page.click('#sRec'); await page.fill('#srP', '258047'); await page.click('#srF button[type=submit]');
  await page.waitForSelector('#recCode', { timeout: 20000 });
  const code = (await page.innerText('#recCode')).trim();
  ok(/^[A-Z0-9]{5}(-[A-Z0-9]{5}){3}$/.test(code), 'recovery code available in settings (' + code.length + ' chars)');
  await page.goto(BASE + '#/vault'); await page.waitForSelector('.folder');
  ok(await page.locator('.strip:has-text("Save your recovery code")').count() === 0, 'reminder gone once the code was shown');
  ok(true, 'vault created and open');

  /* 2. add passport (60 days) */
  const exp60 = await V('return u.addDays(u.today(), 60)');
  await page.click('.folder:has-text("IDs & Visas")'); await page.waitForSelector('#vAdd'); await page.click('#vAdd'); await page.click('[data-kind="passport"]');
  await page.fill('#dTitle', 'Test Passport'); await page.fill('#dNum', 'N1234567'); await page.fill('#dHolder', 'Test Person'); await page.fill('#dExp', exp60);
  await page.click('#dF button[type=submit]');
  await page.waitForSelector('.fld:has-text("Number")');
  const docId = (await page.evaluate(() => location.hash)).split('/')[2];
  ok(!!docId, 'passport saved, detail view open');
  ok((await page.innerText('.fld:has-text("Number") .fv')).indexOf('4567') >= 0 && (await page.innerText('.fld:has-text("Number") .fv')).indexOf('N123') < 0, 'number is masked on screen');
  const raw = await V('return JSON.stringify(await d.db.vault.toArray())');
  ok(raw.indexOf('N1234567') < 0 && raw.indexOf('Test Passport') < 0 && raw.indexOf('Test Person') < 0, 'stored record has no plain title, holder or number');
  ok(raw.indexOf('"kind":"passport"') >= 0 && raw.indexOf(exp60) >= 0, 'kind and expiry stay plain for reminders');

  /* 3. photo */
  page.once('filechooser', fc => fc.setFiles(PNG));
  await page.click('#dPhoto');
  await page.waitForSelector('#toast:has-text("KB encrypted")', { timeout: 15000 });
  const fileHead = await V('const f = (await d.db.vaultFiles.toArray())[0]; const b = atob(f.enc.ct.slice(0, 8)); return [b.charCodeAt(0), b.charCodeAt(1), f.docId]');
  ok(fileHead[2] === docId && !(fileHead[0] === 0x89 && fileHead[1] === 0x50) && !(fileHead[0] === 0xFF && fileHead[1] === 0xD8), 'photo stored encrypted (no PNG/JPEG header)');
  await page.waitForSelector('.thumb'); await page.waitForTimeout(300);
  ok((await page.getAttribute('.thumb', 'style') || '').indexOf('blob:') >= 0, 'photo decrypts into a thumbnail');
  const fsz = await V('const r = await m.fileBlob(a); return r.blob.size', (await V('return (await d.db.vaultFiles.toArray())[0].id')));
  ok(fsz > 1000 && fsz < 360 * 1024, 'photo compressed to ' + Math.round(fsz / 1024) + ' KB');
  await page.screenshot({ path: SHOTS + '/vault-doc-375.png', fullPage: true });

  /* 4. renewal task: exactly once, never resurrected, new cycle on new expiry */
  const renewCount = 'return (await d.all("tasks")).filter(t => t.title === "Renew passport" && t.status === "open").length';
  await V('await m.syncVaultTasks(); await m.syncVaultTasks(); await m.syncVaultTasks();');
  ok(await V(renewCount) === 1, 'one "Renew passport" task after 3 syncs');
  await V('const t = (await d.all("tasks")).find(t => t.title === "Renew passport"); await d.remove("tasks", t.id); await m.syncVaultTasks();');
  ok(await V(renewCount) === 0, 'deleted renewal task stays deleted');
  await page.click('#dEdit'); await page.fill('#dExp', await V('return u.addDays(u.today(), 50)')); await page.click('#dF button[type=submit]'); await page.waitForTimeout(400);
  ok(await V(renewCount) === 1, 'new expiry date starts a new renewal task');

  /* 5. Home documents card */
  await page.goto(BASE + '#/vault/f-' + encodeURIComponent('IDs & Visas')); await page.waitForSelector('#vAdd');
  await page.click('#vAdd'); await page.click('[data-kind="visa"]');
  await page.fill('#dExp', await V('return u.addDays(u.today(), 20)')); await page.click('#dF button[type=submit]'); await page.waitForSelector('.fld');
  await page.goto(BASE + '#/vault'); await page.waitForSelector('.vrow'); await page.screenshot({ path: SHOTS + '/vault-list-375.png', fullPage: true });
  await page.goto(BASE + '#/home'); await page.waitForSelector('.dash');
  await page.goto(BASE + '#/apps'); await page.waitForSelector('.app-t');
  ok((await page.innerText('.app-t:has-text("Documents")')).indexOf('2 expiring') >= 0, 'Apps tile shows 2 expiring documents');
  /* a CV in its own folder */
  await page.goto(BASE + '#/vault/f-CV'); await page.waitForSelector('#vAdd'); await page.click('#vAdd');
  await page.fill('#dTitle', 'Test CV 2026'); await page.click('#dF button[type=submit]'); await page.waitForSelector('#dPhoto');
  await page.goto(BASE + '#/vault'); await page.waitForSelector('.folder');
  ok((await page.innerText('.folder:has-text("CV")')).indexOf('1 item') >= 0, 'CV folder counts the new CV');
  ok(await V('return (await d.all("tasks")).filter(t => t.title.indexOf("Renew") === 0 && t.status === "open").length') === 2, 'no renewal task for a CV without expiry');
  await page.goto(BASE + '#/home'); await page.waitForSelector('.dash'); ok((await page.innerText('#view')).indexOf('Test Passport') < 0, 'Home never shows document names');
  await page.screenshot({ path: SHOTS + '/home-vault-375.png', fullPage: true });

  /* 6. locks */
  await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; });
  ok(await V('return m.isUnlocked()') === true, 'switching apps briefly keeps the vault open');
  ok(await V('return m.idleMs()') === 600000, 'auto-lock set to 10 minutes');
  await V('m.lock()');
  await page.goto(BASE + '#/search'); await page.fill('#q', 'passport'); await page.waitForTimeout(300);
  ok((await page.innerText('#res')).indexOf('Documents locked') >= 0 && (await page.innerText('#res')).indexOf('Test Passport') < 0, 'search hides documents while locked');
  await page.goto(BASE + '#/vault'); await page.waitForSelector('.pad');
  await page.screenshot({ path: SHOTS + '/vault-pin-375.png' });
  await typePin('111111'); await page.waitForSelector('.pin-msg:has-text("Wrong PIN")', { timeout: 15000 });
  ok(true, 'wrong PIN rejected');
  await typePin('258047'); await page.waitForSelector('.folder', { timeout: 15000 });
  ok(true, 'right PIN unlocks');
  await page.goto(BASE + '#/search'); await page.fill('#q', 'passport'); await page.waitForTimeout(300);
  ok((await page.innerText('#res')).indexOf('Test Passport') >= 0, 'search finds the document when unlocked');
  await V('m.setIdleMs(500)'); await page.waitForTimeout(900);
  ok(await V('return m.isUnlocked()') === false, 'idle timer locks the vault');
  await V('m.setIdleMs(120000)');

  /* 7. change PIN and recovery */
  ok(await V('return (await m.unlock("258047"))') === 'ok', 'unlock via API');
  ok(await V('return m.changePin("258047", "369258")') === true, 'PIN changed');
  ok(await V('m.lock(); return m.unlock("258047")') === 'wrong', 'old PIN no longer works');
  ok(await V('return m.unlock("369258")') === 'ok', 'new PIN works');
  ok(await V('m.lock(); const r = await m.recoverWithCode(a.toLowerCase(), "147036"); return r + ":" + m.docs().some(x => x.data.title === "Test Passport")', code) === 'ok:true', 'recovery code (any case) opens vault, data intact');
  ok(await V('m.lock(); return m.unlock("147036")') === 'ok', 'PIN set during recovery works');

  /* 8. throttle */
  const tr = await V('m.lock(); const r = []; for (let i = 0; i < 5; i++) r.push(await m.unlock("000001")); r.push(await m.unlock("147036")); r.push(await m.waitSeconds()); return r');
  ok(tr[5] === 'wait' && tr[6] > 20, '5 wrong tries forces a wait (' + tr[6] + ' s)');
  await V('await d.setSetting("vaultFails", {n:0, until:0}); await m.unlock("147036")');

  /* 9. backup → wipe → restore */
  await page.goto(BASE + '#/more/backup'); await page.waitForSelector('#bSave');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#bSave')]);
  const file = SHOTS + '/vault-backup.json'; await dl.saveAs(file);
  const bk = fs.readFileSync(file, 'utf8');
  ok(bk.indexOf('N1234567') < 0 && bk.indexOf('Test Passport') < 0, 'backup file has no plain document data');
  await V('m.lock(); for (const t of d.TABLES) await d.db[t].clear(); m.resetMetaCache();');
  page.once('filechooser', fc => fc.setFiles(file));
  await page.click('#bLoad'); await page.waitForSelector('#dlgWrap:not([hidden])'); await page.click('#dlg [data-y]'); await page.waitForTimeout(500);
  const rs = await V('const r = await m.unlock("147036"); const fid = (await d.all("vaultFiles"))[0].id; const b = await m.fileBlob(fid); return r + ":" + m.docs().filter(x => x.kind !== "cv").length + ":" + (b && b.blob.size > 1000)');
  ok(rs === 'ok:2:true', 'restored vault unlocks with same PIN, photo decrypts (' + rs + ')');

  /* 10. different vault on restore is skipped, not merged */
  const other = JSON.parse(bk); other.tables.settings.forEach(r => { if (r.id === 'vaultKey') { r.v.keyId = 'other'; r.up = Date.now() + 1e6; } });
  const p = await page.evaluate(async t => { const b = await import('./js/backup.js'); const r = await b.previewRestore(t); return r.vaultSkipped; }, JSON.stringify(other));
  ok(p === true, 'backup from a different vault is skipped when this device has documents');

  ok(await page.evaluate(() => Array.prototype.some.call(document.querySelectorAll('*'), el => { const s = getComputedStyle(el); return s.backdropFilter && s.backdropFilter !== 'none'; })) === false, 'no backdrop-filter');
  ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  await browser.close();
  console.log(fails ? fails + ' FAILED' : 'ALL PASSED');
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
