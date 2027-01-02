// בדיקות הגיבוי מול Google Drive אמיתי, בהרצה מקומית בלבד. חשבון בדיקה ונתונים מומצאים. הוראות: README.md.
//   node drive-real/run.js             מול Drive אמיתי (הטוקן מוקלד בשדה מוסתר)
//   node drive-real/run.js --dry-run   אותו קוד מול Drive מדומה, בלי טוקן ובלי רשת
//   node drive-real/run.js --cleanup   מוחק רק קבצים שהבדיקה יצרה, אחרי הרצה שנקטעה
//   --chrome                           עם Google Chrome המותקן במחשב, כשהורדת Chromium נכשלת
// אינו חלק מ-npm test ומ-CI.
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), readline = require('readline');
const { execFileSync } = require('child_process');
const { chromium } = require('playwright');
const { fakeDrive } = require('../helpers/drive');
const { days } = require('../helpers/data');

const NEW = path.resolve(__dirname, '../..');
const OLD_COMMIT = '6070d0e693b1b8490650fd16c20de912cb45eb83'; // main לפני T-17
const G = 'https://www.googleapis.com', FILES = G + '/drive/v3/files', NAME = 'salary-app-backup.json';
const DRY = process.argv.includes('--dry-run'), CLEANUP = process.argv.includes('--cleanup');

// --- הגנות על הטוקן ---
if (process.env.DEBUG || process.env.NODE_DEBUG || process.env.PWDEBUG || /--inspect/.test(process.execArgv.join(' ') + (process.env.NODE_OPTIONS || ''))) {
  console.log('STOP: כבה את DEBUG, NODE_DEBUG, PWDEBUG ו---inspect. הם עלולים להדפיס את הטוקן.'); process.exit(2);
}
let token = '';
for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream);
  stream.write = (chunk, ...rest) => write(token ? String(chunk).split(token).join('[TOKEN]') : chunk, ...rest);
}
const ask = (question, hidden) => new Promise((resolve, reject) => {
  if (!process.stdin.isTTY) return reject(new Error('צריך להריץ בטרמינל אינטראקטיבי, ידנית'));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  let muted = false;
  if (hidden) rl._writeToOutput = s => { if (!muted) process.stdout.write(s); };
  rl.question(question, answer => { rl.close(); if (hidden) process.stdout.write('\n'); resolve(answer.trim()); });
  muted = !!hidden;
});

// --- הדרך היחידה ל-Drive. רק כאן מצורף הטוקן, ורק לכתובת של Google. ---
let send = (url, options) => fetch(url, options);
function call(url, { method = 'GET', headers = {}, body } = {}) {
  if (new URL(url).origin !== G) throw new Error('כתובת לא צפויה');
  const h = {};
  for (const [k, v] of Object.entries(headers)) if (!['authorization', 'host', 'origin', 'referer', 'content-length', 'accept-encoding', 'connection'].includes(k.toLowerCase()) && !k.startsWith(':')) h[k] = v;
  h.Authorization = `Bearer ${token}`;
  return send(url, { method, headers: h, body, redirect: 'error' });
}
async function api(url, options = {}) {
  const r = await call(url, options), text = await r.text();
  let json; try { json = JSON.parse(text); } catch {}
  return { status: r.status, text, json, error: json?.error?.message };
}
const JSONH = { 'Content-Type': 'application/json' };
const FIELDS = 'id,name,modifiedTime,size,sha256Checksum,appProperties';
const listPage = (size = 100, pageToken = '') => api(`${FILES}?spaces=appDataFolder&orderBy=modifiedTime%20desc&pageSize=${size}&fields=nextPageToken,files(${FIELDS})&q=${encodeURIComponent('trashed=false')}${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`);
const content = async id => (await api(`${FILES}/${id}?alt=media`)).json;
const remove = id => api(`${FILES}/${id}`, { method: 'DELETE' });
const setModified = (id, iso) => api(`${FILES}/${id}?fields=modifiedTime`, { method: 'PATCH', headers: JSONH, body: JSON.stringify({ modifiedTime: iso }) });
const multipart = (text, appProperties = {}) => {
  const B = 'b' + crypto.randomBytes(8).toString('hex');
  return api(`${G}/upload/drive/v3/files?uploadType=multipart&fields=${FIELDS}`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${B}` }, body: `--${B}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: NAME, parents: ['appDataFolder'], mimeType: 'application/json', appProperties })}\r\n--${B}\r\nContent-Type: application/json\r\n\r\n${text}\r\n--${B}--` });
};

// --- הרצה יבשה: אותו קוד, מול Drive מדומה ---
function useFake() {
  const fake = fakeDrive();
  token = 'dry-run-token';
  send = (url, { method, headers, body }) => new Promise(resolve => {
    const u = new URL(url), text = body === undefined || body === null ? null : String(body);
    const json = (o, status = 200) => resolve(new Response(JSON.stringify(o), { status }));
    const id = u.pathname.startsWith('/drive/v3/files/') ? u.pathname.split('/files/')[1] : '';
    if (headers.Authorization !== `Bearer ${token}`) return json({ error: { message: 'no token' } }, 401);
    if (method === 'POST' && u.pathname === '/drive/v3/files') { const f = fake.add(null); return json({ id: f.id, modifiedTime: f.modifiedTime }); }
    if (method === 'PATCH' && id) { const f = fake.files.find(x => x.id === id); f.modifiedTime = JSON.parse(text).modifiedTime; fake.files.sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)); return json({ modifiedTime: f.modifiedTime }); }
    const route = { request: () => ({ url: () => url, method: () => method, postData: () => text, postDataJSON: () => JSON.parse(text) }), fulfill: ({ status = 200, body: out = '' }) => resolve(new Response(status === 204 ? null : out, { status })) };
    Promise.resolve().then(() => fake.routes[0][1](route)).catch(() => json({ error: { message: 'bad request' } }, 400));
  });
}

// --- תוצאות ---
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : JSON.stringify(info).slice(0, 300)); };
const synthetic = j => j?.app === 'salary-work-hours' && /^dev_real/.test(j.sourceDeviceId || '');

async function cleanupOnly() {
  let pageToken = '', removed = 0, kept = 0;
  const all = [];
  do { const p = await listPage(100, pageToken); if (p.status !== 200) throw new Error(`list ${p.status}`); all.push(...p.json.files); pageToken = p.json.nextPageToken || ''; } while (pageToken);
  for (const f of all) { if (synthetic(await content(f.id))) { await remove(f.id); removed++; } else kept++; }
  console.log(`נמחקו ${removed} קבצי בדיקה. נשארו ${kept} קבצים שלא נגענו בהם.`);
}

// --- התנהגות Drive שהאפליקציה מניחה ---
async function probe() {
  const body = (n, extra = '') => JSON.stringify({ app: 'salary-work-hours', backupVersion: 1, exportedAt: new Date().toISOString(), sourceDeviceId: 'dev_realP', n, extra, data: { shifts: [], settings: {}, payslips: {} } });
  const made = [];
  try {
    const empty = await api(`${FILES}?fields=${FIELDS}`, { method: 'POST', headers: JSONH, body: JSON.stringify({ name: NAME, parents: ['appDataFolder'], mimeType: 'application/json' }) });
    made.push(empty.json?.id);
    check('drive: empty file is listed with size 0', String((await listPage()).json.files[0]?.size) === '0', empty.error);
    await remove(empty.json.id);
    const text = body(1, 'עברית\r\n--x\r\n"\\ 🚆');
    const a = await multipart(text, { deviceId: 'dev_realP', shiftCount: '0' });
    made.push(a.json?.id);
    const got = await api(`${FILES}/${a.json?.id}?alt=media`);
    check('drive: one-request create returns the same content', a.status === 200 && got.text === text, [a.status, a.error]);
    const listed = (await listPage()).json.files.find(f => f.id === a.json.id);
    check('drive: appProperties and sha256Checksum in list', listed?.appProperties?.deviceId === 'dev_realP' && listed.sha256Checksum === crypto.createHash('sha256').update(text).digest('hex'), listed);
    check('drive: modifiedTime of upload equals list', a.json.modifiedTime === listed?.modifiedTime, [a.json.modifiedTime, listed?.modifiedTime]);
    const two = await Promise.all([multipart(body(2)), multipart(body(3))]);
    two.forEach(r => made.push(r.json?.id));
    const p1 = await listPage(2), p2 = p1.json.nextPageToken ? await listPage(2, p1.json.nextPageToken) : null;
    check('drive: same name twice, at once, both kept', two.every(r => r.status === 200), two.map(r => r.status));
    check('drive: paging and newest-first order across pages', p1.json.files.length === 2 && p2?.json.files.length === 1 && p1.json.files[1].modifiedTime >= p2.json.files[0].modifiedTime, [p1.status, p2?.status]);
    const old = new Date(Date.now() - 100 * 864e5).toISOString(), m = await setModified(a.json.id, old);
    check('drive: modifiedTime can be set (used to age files)', m.status === 200 && m.json.modifiedTime === old, [m.status, m.error]);
    const count = (await listPage()).json.files.length;
    const cut = await api(`${G}/upload/drive/v3/files?uploadType=multipart`, { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=x' }, body: `--x\r\nContent-Type: application/json\r\n\r\n{"name":"${NAME}","parents":["appDataFolder"]}\r\n--x\r\nContent-Type: application/json\r\n\r\n{"cut` });
    if (cut.json?.id) made.push(cut.json.id);
    check('drive: truncated multipart upload is rejected', cut.status >= 400 && (await listPage()).json.files.length === count, [cut.status]);
  } finally {
    for (const id of made.filter(Boolean)) await remove(id);
    check('drive: probe files deleted', (await listPage()).json.files.length === 0);
  }
}

// --- האפליקציה עצמה: main (גרסה ישנה) והענף הזה (חדשה) ---
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json' };
function checkoutOld() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mahberet-old-')), tar = path.join(dir, 'old.tar');
  execFileSync('git', ['-C', NEW, 'archive', '-o', tar, OLD_COMMIT]);
  execFileSync('tar', ['-xf', 'old.tar'], { cwd: dir });
  fs.rmSync(tar);
  return dir;
}
async function serve() {
  const s = { root: NEW };
  s.srv = http.createServer((q, r) => {
    const f = path.join(s.root, decodeURIComponent(q.url.split('?')[0]));
    if (!f.startsWith(s.root + path.sep)) { r.writeHead(403); return r.end(); }
    fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(d || ''); });
  });
  await new Promise(done => s.srv.listen(0, '127.0.0.1', done));
  s.url = `http://127.0.0.1:${s.srv.address().port}/index.html`;
  return s;
}

const files = async () => Promise.all((await listPage()).json.files.map(async f => { const j = await content(f.id); return { ...f, n: j?.data?.shifts?.length, from: j?.sourceDeviceId }; }));
const age = async (id, daysAgo) => {
  const newest = Date.parse((await listPage()).json.files[0].modifiedTime);
  const r = await setModified(id, new Date(newest - daysAgo * 864e5).toISOString());
  if (r.status !== 200) throw new Error('age ' + r.status);
};

async function scenarios(browser, servers, OLD) {
  const device = async (id, shifts) => {
    const s = await serve(); servers.push(s);
    const context = await browser.newContext({ serviceWorkers: 'block' });
    // הדף מחזיק טוקן דמה בלבד. שום כתובת חיצונית חוץ מ-Google Drive לא נטענת.
    await context.route(u => u.hostname !== '127.0.0.1', async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin !== G) return route.abort();
      const cors = { 'access-control-allow-origin': '*' };
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
      try {
        const r = await call(req.url(), { method: req.method(), headers: req.headers(), body: req.postDataBuffer() ?? undefined });
        const body = Buffer.from(await r.arrayBuffer());
        await route.fulfill({ status: r.status, headers: { ...cors, 'content-type': r.headers.get('content-type') || 'application/json' }, body: r.status === 204 ? undefined : body });
      } catch { await route.abort().catch(() => {}); }
    });
    await context.addInitScript(([id, sh]) => {
      if (localStorage.getItem('zz')) return;
      localStorage.setItem('zz', '1'); localStorage.setItem('salaryApp.deviceId.v1', id);
      localStorage.setItem('salaryApp.driveBackup.v1', '{"connected":true,"autoBackup":true}');
      localStorage.setItem('salaryApp.shifts.v1', JSON.stringify(sh));
    }, [id, shifts]);
    const p = await context.newPage();
    p.d = []; p.ok = true; p.err = [];
    p.on('pageerror', e => p.err.push(e.message));
    p.on('dialog', x => { p.d.push(x.message()); (p.ok ? x.accept() : x.dismiss()).catch(() => {}); });
    p.token = () => p.evaluate(() => { driveAccessToken = 'placeholder'; driveTokenExpiresAt = Date.now() + 3600e3; });
    p.open = async root => { s.root = root || s.root; await (p.url() === 'about:blank' ? p.goto(s.url) : p.reload()); await p.waitForTimeout(1500); await p.token(); };
    return p;
  };
  const backup = (p, silent) => p.evaluate(s => backupToDrive(s).then(r => (r ? 'uploaded' : 'skipped'), e => e.message), silent);
  const edit = (p, note) => p.evaluate(n => { const s = JSON.parse(localStorage.getItem(KEY_SHIFTS)); s[0].notes = n; localStorage.setItem(KEY_SHIFTS, JSON.stringify(s)); }, note);
  const count = p => p.evaluate(() => JSON.parse(localStorage.getItem(KEY_SHIFTS)).length);
  const meta = p => p.evaluate(() => getDriveBackupMeta());
  const v = (p, f, arg) => p.evaluate(([f, a]) => window.driveVersions[f](a), [f, arg]);
  const restored = async (p, fn, arg) => { await Promise.all([p.waitForEvent('load', { timeout: 30000 }), p.evaluate(fn, arg)]); await p.waitForTimeout(1500); await p.token(); };
  const restoreButton = () => { restoreFromDrive(); };
  const restoreToken = t => { window.driveVersions.restore(t); };

  // תאימות: גרסה ישנה יוצרת גיבוי, והמכשיר משתדרג
  const a = await device('dev_realA', days('2026-10-01', 30)); await a.open(OLD);
  await backup(a, false);
  let f = await files(); check('old app: one backup file', f.length === 1 && f[0].n === 30, f); const legacyId = f[0]?.id;
  await a.open(NEW); a.d.length = 0;
  let r = await backup(a, true); f = await files(); check('upgrade, no change: nothing new, no warning', f.length === 1 && !(await meta(a)).paused, [r, f.length]);
  await edit(a, 'v2'); r = await backup(a, true); f = await files(); check('upgrade, change: new file, legacy kept', r === 'uploaded' && f.length === 2 && f.some(x => x.id === legacyId), [r, f.length]);
  let list = await v(a, 'list'); check('details readable from list', list.items?.[0]?.shiftCount === 30, list);
  await a.open(); r = await backup(a, false); check('reopen: identical data not duplicated', (await files()).length === 2, [r]);
  // מניעת דריסה
  const c = await device('dev_realB', days('2026-11-01', 5)); await c.open(NEW);
  r = await backup(c, true); check('other device, auto: skipped and paused', r === 'skipped' && !!(await meta(c)).paused && (await files()).length === 2, [r]);
  c.ok = false; r = await backup(c, false); check('manual, cancel: nothing written', r === 'skipped' && (await files()).length === 2, r);
  const before = (await files())[0].id; c.ok = true; r = await backup(c, false); f = await files(); check('manual, approve: new file marks the replaced one', f.length === 3 && f[0].appProperties?.replaces === before && f.some(x => x.id === before), [r, f[0]?.appProperties]);
  r = await backup(a, true); check('first device after that: paused, no write', r === 'skipped' && (await files()).length === 3, r);
  // גרסאות קודמות ושחזור
  list = await v(a, 'list'); check('list: 3 items, kept-until on the approved pair', list.ok && list.items.length === 3 && list.items.filter(i => i.keptUntil).length === 2, list);
  const cmp = await v(a, 'compare', list.items[0].id); check('compare other device version', cmp.ok && cmp.comparison.shiftCount.after === 5, cmp);
  await restored(a, restoreToken, cmp.token); check('restore newest version', await count(a) === 5, await count(a));
  const cmp2 = await v(a, 'compare', legacyId); check('compare legacy version', cmp2.ok && cmp2.comparison.shiftCount.after === 30, cmp2);
  await restored(a, restoreToken, cmp2.token); const newestBefore = (await files())[0].id;
  r = await backup(a, true); if (r !== 'uploaded') { await edit(a, 'after-old'); r = await backup(a, true); } f = await files();
  check('after restoring old version: new file, protects previous newest', r === 'uploaded' && f[0].appProperties?.replaces === newestBefore, [r, f[0]?.appProperties]);
  await a.evaluate(() => { resetAllAppData(); }); await a.waitForTimeout(2500); await a.token();
  await a.evaluate(() => applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]));
  let n = (await files()).length; r = await backup(a, true); check('reset + 1 shift, auto: skipped', r === 'skipped' && (await files()).length === n, r);
  await restored(a, restoreButton); check('restore button restores newest', await count(a) === (await files())[0].n, [await count(a)]);
  // כתיבה מקבילה
  await restored(c, restoreButton); await edit(a, 'pa'); await edit(c, 'pc'); n = (await files()).length;
  const both = await Promise.all([backup(a, true), backup(c, true)]); f = await files();
  check('parallel: nothing overwritten', f.length === n + both.filter(x => x === 'uploaded').length, [both, n, f.length]);
  console.log('     parallel results', both.join(' / '), '| paused', !!(await meta(a)).paused, !!(await meta(c)).paused);
  // גרסה ישנה כותבת אחרי שיש כמה קבצים
  await c.open(OLD); await restored(c, restoreButton); check('old app restores newest', await count(c) === (await files())[0].n, await count(c));
  await edit(c, 'old-writes'); n = (await files()).length; const olderIds = (await files()).slice(1).map(x => x.id); r = await backup(c, false); f = await files();
  check('old app backup: overwrites only newest, older intact', f.length === n && olderIds.every(id => f.some(x => x.id === id)), [r, n, f.length]);
  list = await v(a, 'list'); check('new app: details unknown for file changed by old app', list.items?.[0]?.shiftCount === null, list.items?.[0]);
  // מדיניות שמירה. הניקוי מופעל רק בתוך הבדיקה
  await restored(a, restoreButton);
  await backup(a, true); n = (await files()).length; await edit(a, 'off'); await backup(a, true); check('cleanup off by default: nothing deleted', (await files()).length === n + 1, [n]);
  await a.evaluate(() => { driveCleanupEnabled = true; });
  for (let i = 0; i < 12; i++) { await edit(a, 'k' + i); await backup(a, true); }
  f = await files(); const held = (await v(a, 'list')).items.filter(i => i.keptUntil).map(i => i.id);
  check('cleanup: 10 recent + protected + other devices', f.length >= 10 && held.every(id => f.some(x => x.id === id)) && f.some(x => x.from === 'dev_realB'), [f.length, held.length]);
  console.log('     files', f.length, '| protected', held.length);
  const holders = f.filter(x => x.appProperties?.replaces); for (const h of holders) await age(h.id, 100);
  await edit(a, 'aged'); await backup(a, true); let g = await files();
  check('after 90 days the protection ends', holders.every(h => !g.some(x => x.id === h.id)) && g.length <= f.length, [f.length, g.length]);
  check('last backup of the other device survives cleanup', g.some(x => x.from === 'dev_realB'), g.map(x => x.from));
  // נתונים פגומים
  const ids = g.map(x => x.id); await a.evaluate(() => localStorage.setItem('salaryApp.payslips.v1', '{bad')); a.ok = true; r = await backup(a, false); g = await files();
  check('damaged data, approved: marked incomplete, nothing deleted', g[0].appProperties?.incomplete === '1' && ids.every(id => g.some(x => x.id === id)), [r, g[0]?.appProperties]);
  check('page errors', !a.err.length && !c.err.length, [a.err, c.err]);
}

(async () => {
  if (DRY) { useFake(); console.log('DRY RUN: Drive מדומה. שום דבר לא יוצא מהמחשב.'); }
  else {
    if (await ask('הטוקן שייך לחשבון Google נפרד לבדיקות, ולא לחשבון עם גיבויים אמיתיים? הקלד TEST: ') !== 'TEST') throw new Error('בוטל');
    token = (await ask('Access Token (לא יוצג): ', true)).replace(/^Bearer\s+/i, '');
    if (!/^ya29\.[\w.-]+$/.test(token)) { token = ''; throw new Error('זה לא נראה כמו Access Token (מתחיל ב-ya29.)'); }
  }
  const start = await listPage();
  if (start.status !== 200) throw new Error(`אין גישה ל-Drive: HTTP ${start.status}`);
  if (CLEANUP) return cleanupOnly();
  if (start.json.files.length) throw new Error(`STOP: האזור הפרטי אינו ריק (${start.json.files.length} קבצים). לא נגענו בדבר.`);

  const servers = [];
  let browser, old, cleaning;
  // האזור היה ריק בתחילת ההרצה, ולכן כל מה שבו נוצר כאן
  const removeAll = () => (cleaning ||= (async () => {
    let p; do { p = await listPage(); for (const x of p.json?.files || []) await remove(x.id); } while (p.json?.nextPageToken);
    console.log('files left', (await listPage()).json?.files?.length);
  })());
  process.once('SIGINT', () => removeAll().finally(() => process.exit(130)));
  try {
    await probe();
    old = checkoutOld();
    browser = await chromium.launch(process.argv.includes('--chrome') ? { channel: 'chrome' } : {});
    await scenarios(browser, servers, old);
  } finally {
    await browser?.close();
    servers.forEach(s => s.srv.close());
    if (old) fs.rmSync(old, { recursive: true, force: true });
    await removeAll();
  }
  console.log('failed:', failed);
})().catch(e => { failed++; console.log('ERROR', String(e.message).split('\n')[0]); }).finally(() => { token = ''; process.exitCode = failed ? 1 : 0; });
