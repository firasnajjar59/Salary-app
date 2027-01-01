// שחזור גיבוי כשנתוני המשמרות במכשיר תקינים (D5): הכול או כלום, מקובץ ומ-Drive.
const { test, expect, chromium, KEYS, stored, storedShifts } = require('../helpers/app');
const { shift, leave, trip, days } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');
const { fakeNative } = require('../helpers/native');
const { fakePush, fakeNotifications } = require('../helpers/push');

const JOURNAL = 'salaryApp.restoreJournal.v1';
const LOCK = { [KEYS.lock]: { enabled: true, credentialId: 'AAAA' } };
const MINE = { shifts: days('2026-12-01', 3), settings: { baseRate: '60' }, ls: { [KEYS.payslips]: { '2026-10': { net: 5 } }, [KEYS.ddPrev]: { keep: 1 }, [KEYS.theme]: { mode: 'dark' }, [KEYS.events]: [{ id: 'mine', date: '2026-12-20', title: 'שלי' }] } };
const backup = data => ({ app: 'salary-work-hours', backupVersion: 1, data: { shifts: [shift({ id: 'restored' })], settings: {}, payslips: {}, ...data } });
const FULL = backup({ settings: { baseRate: '99' }, payslips: { '2026-11': { net: 1 } }, ddTables: {}, personalEvents: [], calendarPrefs: { a: 1 }, theme: { mode: 'light' }, fonts: { a: 1 }, netGoal: 9000, leaveBalance: { a: 1 }, reportTemplates: [], appMode: 'salary' });
// המפתחות ששחזור מלא נוגע בהם, לפי סדר הכתיבה הישן
const WRITTEN = ['shifts', 'settings', 'payslips', 'ddTables', 'events', 'calPrefs', 'theme', 'fonts', 'goal', 'leave', 'reportTpl', 'mode'];

const choose = (page, body = FULL) => page.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });
const snapshot = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)])));
const last = page => page.dialogs.at(-1)?.message || '';
const arm = (page, on = true) => page.evaluate(v => v ? sessionStorage.setItem('__fail', '1') : sessionStorage.removeItem('__fail'), on);
const expectRestored = async page => {
  expect((await storedShifts(page)).map(s => s.id)).toEqual(['restored']);
  expect((await stored(page, KEYS.settings)).baseRate).toBe('99');
  expect(await page.evaluate(k => localStorage.getItem(k), JOURNAL)).toBeNull();
};
// כתיבה למפתח אחד נכשלת, רק כשהבדיקה מפעילה זאת
const failOn = key => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === key && this === localStorage && sessionStorage.getItem('__fail')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; };
// האפליקציה "נסגרת" מיד אחרי כתיבת המפתח: כל מה שבא אחריה, כולל החזרה לאחור, כבר לא מגיע לאחסון
const dieAfter = key => {
  const P = Storage.prototype, set = P.setItem, remove = P.removeItem; let dead = false;
  const armed = s => s === localStorage && sessionStorage.getItem('__fail');
  P.setItem = function (k, v) { if (dead && armed(this)) return; set.call(this, k, v); if (k === key && armed(this)) dead = true; };
  P.removeItem = function (k) { if (dead && armed(this)) return; remove.call(this, k); if (k === key && armed(this)) dead = true; };
};
// יומן "ישן": התהליך שכתב אותו כבר לא חי. בלי זה הפתיחה ממתינה עד 3 שניות, למקרה שלשונית אחרת עדיין משחזרת
const age = page => page.evaluate(k => { const j = JSON.parse(localStorage.getItem(k)); j.at -= 10000; localStorage.setItem(k, JSON.stringify(j)); }, JOURNAL);
const drivePage = async (boot, file, o = {}) => {
  const drive = fakeDrive({ file });
  const page = await boot({ ...MINE, routes: drive.routes, ...o, ls: { ...MINE.ls, [KEYS.drive]: { connected: true }, [KEYS.device]: 'dev_test', ...(o.ls || {}) } });
  await drive.signIn(page);
  return page;
};
const clickDriveRestore = page => page.evaluate(() => { document.getElementById('cloudRestoreBtn').click(); });

test.describe('כשל באמצע כתיבה', () => {
  for (const key of WRITTEN)
    test(`קובץ, כשל בכתיבת ${key}: שום דבר לא משתנה, וניסיון חוזר מצליח`, async ({ boot }) => {
      const page = await boot({ ...MINE, init: [[failOn, KEYS[key]]] });
      const before = await snapshot(page);
      await arm(page);
      await choose(page);
      await expect.poll(() => last(page)).toContain('כל הנתונים הוחזרו למצבם הקודם');
      expect(last(page)).toContain('אין מספיק מקום');
      expect(await snapshot(page)).toEqual(before);
      expect(await page.evaluate(() => shifts.length)).toBe(3); // גם המסך ממשיך לעבוד עם הנתונים הקודמים
      await arm(page, false);
      await Promise.all([page.waitForEvent('load'), choose(page)]);
      await expectRestored(page);
    });

  for (const key of ['settings', 'drive'])
    test(`Drive, כשל בכתיבת ${key}: הודעה, ושום דבר לא משתנה`, async ({ boot }) => {
      const page = await drivePage(boot, FULL, { init: [[failOn, KEYS[key]]] });
      const before = await snapshot(page);
      await arm(page);
      await clickDriveRestore(page);
      await expect.poll(() => last(page)).toContain('כל הנתונים הוחזרו למצבם הקודם');
      await expect(page.locator('#cloudBackupStatus')).toContainText('הוחזרו למצבם הקודם');
      expect(await snapshot(page)).toEqual(before);
      expect(page.errors).toEqual([]);
    });
});

test.describe('סגירה פתאומית באמצע השחזור', () => {
  for (const key of [...WRITTEN, 'ddPrev'])
    test(`אחרי כתיבת ${key}: בפתיחה הבאה חוזר המצב הקודם במלואו`, async ({ boot }) => {
      const page = await boot({ ...MINE, init: [[dieAfter, KEYS[key]]] });
      const before = await snapshot(page);
      await arm(page);
      await choose(page);
      await page.waitForTimeout(500);
      await arm(page, false); await age(page);
      await page.reload(); await page.waitForTimeout(900);
      expect(await snapshot(page)).toEqual(before);
      expect(last(page)).toContain('השחזור הקודם לא הושלם');
      expect(await page.evaluate(() => shifts.length)).toBe(3);
      expect(page.errors).toEqual([]);
    });
});

test('כתיבה שנכשלה בשקט, בלי שגיאה: לא מדווחת כהצלחה, והכול חוזר', async ({ boot }) => {
  const ignore = key => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === key && this === localStorage && sessionStorage.getItem('__fail')) return; real.call(this, k, v); }; };
  const page = await boot({ ...MINE, init: [[ignore, KEYS.leave]] });
  const before = await snapshot(page);
  await arm(page);
  await choose(page);
  await expect.poll(() => last(page)).toContain('כל הנתונים הוחזרו למצבם הקודם');
  expect(await snapshot(page)).toEqual(before);
});

test('סגירה באמצע, וגם ההחזרה נכשלת: אין כתיבה על הנתונים, ובפתיחה שאחריה הם חוזרים', async ({ boot }) => {
  const blockUndo = k => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (key, v) { if (key === k && this === localStorage && sessionStorage.getItem('__blocked')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, key, v); }; };
  const page = await boot({ ...MINE, init: [[dieAfter, KEYS.settings], [blockUndo, KEYS.shifts]] });
  const before = await snapshot(page);
  await arm(page);
  await choose(page);
  await page.waitForTimeout(500);
  await page.evaluate(() => { sessionStorage.removeItem('__fail'); sessionStorage.setItem('__blocked', '1'); });
  await age(page);
  await page.reload(); await page.waitForTimeout(400);
  const box = page.locator('#shiftsRecoveryOverlay');
  await expect(box).toBeVisible(); // לא "רשימה ריקה" שאפשר לשמור
  await expect(box).toContainText('הנתונים הקודמים שמורים במכשיר');
  expect(await box.locator('[data-recover]').evaluateAll(l => l.map(b => b.dataset.recover))).toEqual(['download', 'retry']); // אין פעולה שמחליפה נתונים
  const [dl] = await Promise.all([page.waitForEvent('download'), box.locator('[data-recover="download"]').click()]);
  expect(JSON.parse(require('fs').readFileSync(await dl.path(), 'utf8'))).toEqual(MINE.shifts);
  await page.reload(); await page.waitForTimeout(300); // גם אחרי כמה פתיחות כושלות היומן נשאר
  await expect(box).toBeVisible();
  await page.evaluate(() => { sessionStorage.removeItem('__blocked'); localStorage.setItem(KEY_SHIFTS, '[]'); });
  await Promise.all([page.waitForEvent('load'), page.locator('[data-recover="retry"]').click()]);
  await expect(page.locator('#shiftsRecoveryOverlay')).toHaveCount(0);
  expect(await snapshot(page)).toEqual(before);
});

test('נתוני משמרות פגומים וסגירה באמצע השחזור: גם המקור הפגום חוזר כמו שהיה', async ({ boot }) => {
  const BROKEN = JSON.stringify(MINE.shifts).slice(0, -5);
  for (const key of ['shifts', 'settings', 'mode']) {
    const page = await boot({ settings: MINE.settings, ls: { ...MINE.ls, [KEYS.shifts]: BROKEN }, init: [[dieAfter, KEYS[key]]] });
    const before = await snapshot(page);
    await arm(page);
    await choose(page);
    await page.waitForTimeout(500);
    await arm(page, false); await age(page);
    await page.reload(); await page.waitForTimeout(400);
    expect(await snapshot(page)).toEqual(before);
    await expect(page.locator('#shiftsRecoveryOverlay')).toBeVisible();
  }
});

test('יומן החזרה פגום לא משפיע על הפתיחה ולא חוסם שחזור חדש', async ({ boot }) => {
  const page = await boot({ ...MINE, ls: { ...MINE.ls, [JOURNAL]: '{"before":{"x' } });
  expect(await storedShifts(page)).toEqual(MINE.shifts);
  await Promise.all([page.waitForEvent('load'), choose(page)]);
  await expectRestored(page);
});

test.describe('אחסון מלא באמת (מכסת הדפדפן)', () => {
  const fill = (page, free) => page.evaluate(n => { let size = 1 << 20, v = ''; while (size > 64) { try { localStorage.setItem('fill', v + 'x'.repeat(size)); v += 'x'.repeat(size); } catch { size >>= 1; } } localStorage.setItem('fill', v.slice(n)); }, free);
  test('אין מקום להגנה: השחזור לא מתחיל', async ({ boot }) => {
    const page = await boot(MINE);
    await fill(page, 100);
    const before = await snapshot(page);
    await choose(page);
    await expect.poll(() => last(page)).toContain('לא בוצעה. שום דבר לא שונה');
    expect(await snapshot(page)).toEqual(before);
  });
  test('המקום נגמר באמצע: הכול חוזר', async ({ boot }) => {
    const page = await boot(MINE);
    await fill(page, JSON.stringify(MINE.shifts).length + 15000);
    const before = await snapshot(page);
    await choose(page, backup({ payslips: { big: 'y'.repeat(60000) } }));
    await expect.poll(() => last(page)).toContain('כל הנתונים הוחזרו למצבם הקודם');
    expect(await snapshot(page)).toEqual(before);
  });
});

test.describe('אימות הגיבוי לפני שינוי', () => {
  const ok = shift({ id: 'ok' });
  const without = (k, s = shift({ id: 'bad' })) => { const c = { ...s }; delete c[k]; return c; };
  for (const [name, data] of [
    ['בלי תאריך', { shifts: [ok, without('date')] }], ['תאריך שאינו תאריך', { shifts: [ok, { ...ok, date: 5 }] }],
    ['בלי שעת התחלה', { shifts: [ok, without('start')] }], ['שעת סיום null', { shifts: [ok, { ...ok, end: null }] }], ['שעה לא קריאה', { shifts: [ok, { ...ok, start: 'zz' }] }],
    ['רשומה ריקה', { shifts: [ok, null] }], ['סיבוב ריק', { shifts: [ok, shift({ trips: [null] })] }], ['דיווח ריק', { shifts: [ok, shift({ reports: [null] })] }],
    ['אירוע ריק', { personalEvents: [null] }],
  ]) test(`${name}: נדחה עם הסבר, בלי לשאול ובלי לשנות, מקובץ ומ-Drive`, async ({ boot }) => {
    const page = await drivePage(boot, backup(data));
    const before = await snapshot(page);
    await choose(page, backup(data));
    await expect.poll(() => last(page)).toContain('קובץ הגיבוי פגום');
    if (data.shifts) expect(last(page)).toContain('משמרת 2 מתוך 2');
    await clickDriveRestore(page);
    await expect.poll(() => page.dialogs.length).toBe(2);
    expect(last(page)).toContain('קובץ הגיבוי פגום');
    expect(page.dialogs.every(d => d.type === 'alert')).toBe(true);
    expect(await snapshot(page)).toEqual(before);
    expect(page.errors).toEqual([]);
  });

  test('רשומות ישנות, חלקיות או עם שדות לא מוכרים אינן נפסלות ונשמרות כמו שהן', async ({ boot }) => {
    const old = [
      { id: 'o1', date: '2024-01-02', start: '6:00', end: '14:00' }, { date: '2024-01-03', start: '22:00', end: '06:00:00', future: { a: [1] } },
      { id: 'o3', date: '2024-01-04', dayType: 'sick' }, leave('vacation', '2024-01-05', 100, { id: 'o4' }), { id: 'o5', date: '2024-01-06', start: '', end: '' },
      shift({ id: 'o6', trips: null, reports: null, approvals: [null] }), shift({ id: 'o7', date: '2024-01-07', trips: [trip({ id: 't', startTime: '' })] }),
    ];
    const page = await boot(MINE);
    await Promise.all([page.waitForEvent('load'), choose(page, { app: 'salary-work-hours', backupVersion: 1, data: { shifts: old, settings: {}, payslips: {} } })]);
    await page.waitForTimeout(300);
    expect(await storedShifts(page)).toEqual(old);
    expect(page.errors).toEqual([]);
  });
});

test.describe('נעילה במהלך שחזור', () => {
  const boots = { ...MINE, ls: { ...MINE.ls, ...LOCK } };
  const unlock = page => page.evaluate(() => { startAppUnlockSession(); setPageLocked(false); });
  for (const [name, arrange] of [
    ['בזמן קריאת הקובץ', () => { const real = File.prototype.text; File.prototype.text = async function () { const t = await real.call(this); clearAppUnlockSession(); return t; }; }],
    ['בזמן חלון האישור', () => { window.confirm = () => { clearAppUnlockSession(); return true; }; }],
  ]) test(`קובץ, ננעלה ${name}: השחזור לא מתבצע`, async ({ boot }) => {
    const page = await boot(boots);
    await unlock(page);
    await page.evaluate(arrange);
    const before = await snapshot(page);
    await choose(page);
    await expect.poll(() => last(page)).toContain('האפליקציה נעולה');
    expect(page.dialogs.map(d => d.type)).toEqual(['alert']);
    await expect(page.locator('#appLockOverlay')).toBeVisible();
    expect(await snapshot(page)).toEqual(before);
  });

  for (const action of ['restore', 'connect'])
    test(`Drive (${action}), ננעלה בזמן ההורדה: לא מוצגים פרטי הגיבוי ולא משוחזר`, async ({ boot }) => {
      const page = await drivePage(boot, FULL, { ls: LOCK, ...(action === 'connect' ? { shifts: [] } : {}) });
      await unlock(page);
      const before = await snapshot(page);
      await page.evaluate(() => { const real = inspectDriveBackupFile; inspectDriveBackupFile = async f => { const r = await real(f); clearAppUnlockSession(); return r; }; });
      if (action === 'restore') await clickDriveRestore(page);
      else expect(await page.evaluate(() => handleDriveConnected().catch(e => e.message))).toContain('האפליקציה נעולה');
      await expect(page.locator('#appLockOverlay')).toBeVisible();
      if (action === 'restore') await expect.poll(() => last(page)).toContain('האפליקציה נעולה');
      expect(page.dialogs.some(d => d.type === 'confirm')).toBe(false);
      expect(await snapshot(page)).toEqual(before);
    });
});

test.describe('Google Drive', () => {
  test('חיבור ראשון במכשיר ריק: השחזור מצליח, או שלא משתנה דבר', async ({ boot }) => {
    const page = await drivePage(boot, FULL, { shifts: [], init: [[failOn, KEYS.mode]] });
    const before = await snapshot(page);
    await arm(page);
    expect(await page.evaluate(() => handleDriveConnected().catch(e => e.message))).toContain('הוחזרו למצבם הקודם');
    expect(await snapshot(page)).toEqual(before);
    await arm(page, false);
    await Promise.all([page.waitForEvent('load'), page.evaluate(() => { handleDriveConnected(); })]);
    await expectRestored(page);
    expect(await stored(page, KEYS.drive)).toMatchObject({ connected: true, autoBackup: true });
  });

  const G = 'https://www.googleapis.com/';
  test('אין רשת: הודעה ברורה, לא "קובץ פגום", ושום דבר לא משתנה', async ({ boot }) => {
    const page = await drivePage(boot, null, { routes: [[G, r => r.abort()]] });
    const before = await snapshot(page);
    await clickDriveRestore(page);
    await expect.poll(() => last(page)).toContain('אין חיבור ל-Google Drive');
    expect(await snapshot(page)).toEqual(before);
    expect(page.errors).toEqual([]);
  });
});

test('אנדרואיד: שחזור מצליח, וכשל באמצע לא שולח לווידג׳טים נתונים מהגיבוי', async ({ boot }) => {
  const page = await boot({ ...MINE, init: [fakeNative(), [failOn, KEYS.reportTpl]] });
  const before = await snapshot(page);
  await arm(page);
  await page.evaluate(() => { window.__native.calls.length = 0; });
  await choose(page);
  await expect.poll(() => last(page)).toContain('כל הנתונים הוחזרו למצבם הקודם');
  await page.waitForTimeout(300);
  expect(JSON.stringify(await page.evaluate(() => window.__native.calls))).not.toContain('restored');
  expect(await snapshot(page)).toEqual(before);
  await arm(page, false);
  await Promise.all([page.waitForEvent('load'), choose(page)]);
  await expectRestored(page);
});

test('איפוס מלא מוחק גם יומן החזרה', async ({ boot }) => {
  const page = await boot({ ...MINE, ls: { ...MINE.ls, [JOURNAL]: '{oops' } });
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => { resetAllAppData(); })]);
  expect(await page.evaluate(k => localStorage.getItem(k), JOURNAL)).toBeNull();
});

// מצב שנשאר אחרי שלשונית נסגרה באמצע שחזור: יומן עם הערכים הקודמים, וחלק מהנתונים כבר הוחלפו
const interrupt = (page, ageMs = 0) => page.evaluate(([J, K, ms]) => {
  const keys = [K.shifts, K.settings, K.payslips, K.ddPrev, K.reportTpl], before = Object.fromEntries(keys.map(k => [k, localStorage.getItem(k)]));
  localStorage.setItem(J, JSON.stringify({ at: Date.now() - ms, before }));
  localStorage.setItem(K.shifts, '[]'); localStorage.setItem(K.settings, '{"baseRate":"99"}');
}, [JOURNAL, KEYS, ageMs]);

test.describe('סגירה חוזרת באמצע ההתאוששות', () => {
  for (const mode of ['רגיל', 'נתונים פגומים', 'אחסון צפוף'])
    test(`${mode}: כל צירוף של שתי סגירות, בכל פעולת אחסון, מסתיים במצב הקודם`, async ({ boot }) => {
      const page = await boot(MINE);
      const r = await page.evaluate(([J, K, mode]) => {
        const P = Storage.prototype, set = P.setItem, remove = P.removeItem, copy = K.shifts + '.damaged-1';
        const old = { [K.shifts]: mode === 'נתונים פגומים' ? '[{"id":1' : '[{"id":"mine"}]', [K.settings]: '{"baseRate":"60"}', [K.payslips]: '{"a":1}', [K.ddPrev]: '{"keep":1}', [K.reportTpl]: null };
        const fresh = { [K.shifts]: '[{"id":"restored"}]', [K.settings]: '{"baseRate":"99"}', [K.payslips]: '{}', [K.ddPrev]: null, [K.reportTpl]: '[]' };
        const keys = Object.keys(old), put = (k, v) => v === null ? remove.call(localStorage, k) : set.call(localStorage, k, v);
        const damaged = mode === 'נתונים פגומים', tight = mode === 'אחסון צפוף';
        const arrange = written => {
          keys.forEach((k, i) => put(k, i < written ? fresh[k] : old[k]));
          const before = { ...old }; if (damaged) { delete before[K.shifts]; put(copy, old[K.shifts]); }
          put(J, JSON.stringify({ at: 0, before, ...(damaged ? { copyKey: copy, copyOf: K.shifts } : {}) }));
        };
        // מריץ את ההתאוששות; אחרי n פעולות אחסון האפליקציה "נסגרת". באחסון צפוף כתיבה מצליחה רק אחרי שכל הערכים החדשים פונו
        const run = n => {
          let left = n;
          P.setItem = function (k, v) { if (left-- <= 0) return; if (tight && keys.some(x => fresh[x] !== null && localStorage.getItem(x) === fresh[x])) throw new DOMException('full', 'QuotaExceededError'); set.call(this, k, v); };
          P.removeItem = function (k) { if (left-- <= 0) return; remove.call(this, k); };
          try { return undoInterruptedRestore(); } finally { P.setItem = set; P.removeItem = remove; }
        };
        const back = () => keys.every(k => localStorage.getItem(k) === old[k]);
        const bad = []; let combos = 0;
        for (let written = 0; written <= keys.length; written++) for (let n = 0; n < 16; n++) for (let m = 0; m < 16; m++) {
          arrange(written); combos++;
          for (const ops of [n, m]) { run(ops); if (localStorage.getItem(J) === null && !back()) bad.push(['היומן נמחק מוקדם', written, n, m]); }
          run(Infinity);
          if (!back() || localStorage.getItem(J) !== null) bad.push(['לא הוחזר', written, n, m]);
          remove.call(localStorage, copy);
        }
        return { bad: bad.slice(0, 5), combos };
      }, [JOURNAL, KEYS, mode]);
      expect(r).toEqual({ bad: [], combos: 1536 });
    });

  test('תהליך הלשונית נהרג באמת באמצע הכתיבה, ואז שוב באמצע ההתאוששות', async ({ server }) => {
    const browser = await chromium.launch();
    try {
      const context = await browser.newContext({ serviceWorkers: 'block' });
      await context.addInitScript(k => { // נתקע (ולא חוזר) מיד אחרי כתיבת המפתח, כל עוד הבדיקה מבקשת
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, v) { real.call(this, key, v); if (key === k && localStorage.getItem('__hang')) for (;;); };
      }, KEYS.settings);
      const keep = await context.newPage(); await keep.goto(server.url + '/privacy.html'); // דף בלי האפליקציה, לקריאת האחסון
      await keep.evaluate(([K, s]) => { localStorage.setItem(K.shifts, s); localStorage.setItem(K.settings, '{"baseRate":"60"}'); localStorage.setItem(K.mode, 'full'); localStorage.setItem(K.androidPrompt, '1'); }, [KEYS, JSON.stringify(MINE.shifts)]);
      const cdp = await browser.newBrowserCDPSession();
      const state = p => p.evaluate(([K, J]) => ({ shifts: JSON.parse(localStorage.getItem(K.shifts) || 'null')?.map(s => s.id), rate: JSON.parse(localStorage.getItem(K.settings) || '{}').baseRate, journal: !!localStorage.getItem(J) }), [KEYS, JOURNAL]);
      const renderers = async () => (await cdp.send('SystemInfo.getProcessInfo')).processInfo.filter(p => p.type === 'renderer').map(p => p.id);
      const killAll = async () => { for (const id of await renderers()) try { process.kill(id, 'SIGKILL'); } catch {} };
      const reader = async () => { const p = await context.newPage(); await p.goto(server.url + '/privacy.html'); return p; };

      const app = await context.newPage(); app.on('dialog', d => d.accept().catch(() => {}));
      await app.goto(server.url + '/index.html'); await app.waitForTimeout(500);
      await app.evaluate(() => localStorage.setItem('__hang', '1'));
      choose(app).catch(() => {});
      await new Promise(r => setTimeout(r, 1200));
      await killAll();
      let p = await reader();
      expect(await state(p)).toEqual({ shifts: ['restored'], rate: '99', journal: true }); // נשאר מצב חלקי אמיתי
      await age(p);
      const again = await context.newPage(); again.goto(server.url + '/index.html').catch(() => {}); // ההתאוששות נתקעת אחרי ההגדרות
      await new Promise(r => setTimeout(r, 1200));
      await killAll();
      p = await reader();
      expect((await state(p)).journal).toBe(true);
      await p.evaluate(() => localStorage.removeItem('__hang'));
      const last = await context.newPage(); last.on('dialog', d => d.accept().catch(() => {}));
      await last.goto(server.url + '/index.html'); await last.waitForTimeout(500);
      expect(await state(last)).toEqual({ shifts: MINE.shifts.map(s => s.id), rate: '60', journal: false });
    } finally { await browser.close(); }
  });
});

test.describe('שתי לשוניות', () => {
  const save = page => page.evaluate(() => { applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]); });
  const ids = async page => (await storedShifts(page)).map(s => s.id);

  test('לשונית פתוחה נטענת מחדש אחרי שחזור בלשונית אחרת, ושמירה בה לא דורסת אותו', async ({ boot }) => {
    const a = await boot(MINE), b = await a.openAnother();
    await Promise.all([b.waitForEvent('load'), a.waitForEvent('load'), choose(a)]);
    await b.waitForTimeout(300);
    expect(await b.evaluate(() => shifts.map(s => s.id))).toEqual(['restored']);
    await save(b);
    expect((await ids(a))[0]).toBe('restored');
    expect(await ids(a)).toHaveLength(2);
    expect([...a.errors, ...b.errors]).toEqual([]);
  });

  test('לשונית שנפתחת בזמן שחזור חי לא מחזירה, לא כותבת ולא מציגה רשימה ריקה; אחריו היא נטענת רגיל', async ({ boot }) => {
    const a = await boot(MINE);
    await interrupt(a); // השחזור עדיין "רץ"
    const before = await snapshot(a);
    const b = await a.openAnother();
    await expect(b.locator('#shiftsRecoveryOverlay')).toContainText('שחזור נתונים מתבצע');
    await expect(b.locator('#shiftsRecoveryOverlay button')).toHaveCount(0);
    await save(b);
    const now = await snapshot(b);
    for (const k of [JOURNAL, KEYS.shifts, KEYS.settings]) expect(now[k]).toBe(before[k]);
    await a.evaluate(([J, K]) => { localStorage.setItem(K.shifts, '[{"id":"z","date":"2026-12-02","start":"06:00","end":"14:00"}]'); localStorage.removeItem(J); }, [JOURNAL, KEYS]);
    await expect(b.locator('#shiftsRecoveryOverlay')).toHaveCount(0, { timeout: 8000 });
    expect(await ids(b)).toEqual(['z']);
  });

  test('לשונית אחת נסגרה באמצע שחזור: השנייה מחזירה את הנתונים לבד', async ({ boot }) => {
    const a = await boot(MINE), b = await a.openAnother();
    const before = await snapshot(a);
    await interrupt(a); await a.close();
    await expect.poll(() => last(b), { timeout: 9000 }).toContain('השחזור הקודם לא הושלם');
    expect(await snapshot(b)).toEqual(before);
    expect(await b.evaluate(() => shifts.length)).toBe(3);
  });

  test('שחזור חדש לא דורס יומן ממתין', async ({ boot }) => {
    const page = await boot(MINE);
    const before = await snapshot(page);
    await interrupt(page);
    const pending = await snapshot(page);
    const [message, journal] = await page.evaluate(([p, J]) => { let m; try { applyBackupPayload(p); } catch (e) { m = e.message; } return [m, localStorage.getItem(J)]; }, [FULL, JOURNAL]);
    expect(message).toContain('שחזור קודם עדיין לא הסתיים');
    expect(journal).toBe(pending[JOURNAL]);
    await expect.poll(() => last(page), { timeout: 9000 }).toContain('השחזור הקודם לא הושלם'); // נטען מחדש ומחזיר
    expect(await snapshot(page)).toEqual(before);
  });
});

test.describe('גיבוי וסנכרון לא פועלים על נתונים חלקיים', () => {
  test('Drive וקובץ: מושהים כל עוד השחזור לא הסתיים, וחוזרים אחריו', async ({ boot }) => {
    const drive = fakeDrive();
    const page = await boot({ ...MINE, ls: { ...MINE.ls, [KEYS.drive]: { connected: true, autoBackup: true } }, routes: drive.routes });
    await drive.signIn(page);
    let downloads = 0; page.on('download', () => downloads++);
    const saved = (await snapshot(page))[KEYS.shifts];
    await interrupt(page);
    await page.evaluate(async () => { await backupToDrive(true); await backupToDrive(false); downloadBackupJson(); });
    await page.waitForTimeout(200);
    expect(drive.requests).toEqual([]); expect(downloads).toBe(0);
    expect(last(page)).toContain('מתבצע שחזור נתונים');
    await expect(page.locator('#cloudBackupStatus')).toContainText('הגיבוי בענן לא שונה');
    await page.evaluate(([J, k, v]) => { localStorage.setItem(k, v); localStorage.removeItem(J); }, [JOURNAL, KEYS.shifts, saved]);
    await page.evaluate(() => backupToDrive(true));
    expect(drive.uploads[0].data.shifts).toEqual(MINE.shifts);
  });

  test('שחזור בלשונית אחרת באמצע בניית הגיבוי: הגיבוי נזרק', async ({ boot }) => {
    const drive = fakeDrive();
    const page = await boot({ ...MINE, ls: { ...MINE.ls, [KEYS.drive]: { connected: true, autoBackup: true } }, routes: drive.routes });
    await drive.signIn(page);
    await page.evaluate(J => { const real = buildBackupPayload; buildBackupPayload = () => { const p = real(); localStorage.setItem(J, JSON.stringify({ at: Date.now(), before: {} })); return p; }; }, JOURNAL);
    await page.evaluate(() => backupToDrive(true));
    expect(drive.requests).toEqual([]);
  });

  test('אנדרואיד: בזמן שחזור ובהתאוששות שנכשלה אין סנכרון לווידג׳טים ולתזכורות, והפעולות מהווידג׳ט לא נצרכות', async ({ boot }) => {
    const page = await boot({ ...MINE, init: [fakeNative({ consumeWidgetMutations: { mutations: [{ type: 'x' }] } }), [failOn, KEYS.shifts]] });
    const before = await snapshot(page);
    const calls = () => page.evaluate(() => window.__native.calls.map(c => c[0]).filter(n => /^sync|^consumeWidget/.test(n)));
    await page.evaluate(() => { window.__native.calls.length = 0; });
    await interrupt(page, 10000); await page.evaluate(() => { window.SalaryNativeBridge.syncAll(true); });
    await page.waitForTimeout(200);
    expect(await calls()).toEqual([]);
    await arm(page); await page.reload(); await page.waitForTimeout(1500); // ההחזרה נכשלת
    await expect(page.locator('#shiftsRecoveryOverlay')).toBeVisible();
    expect(await calls()).toEqual([]);
    await arm(page, false); await page.reload(); await page.waitForTimeout(1500);
    expect(await snapshot(page)).toMatchObject({ [KEYS.shifts]: before[KEYS.shifts], [KEYS.settings]: before[KEYS.settings] });
    expect(await calls()).toContain('syncLiveState');
  });
});

test('Push: על נתונים חלקיים לא מבטלים תזכורות קיימות', async ({ boot }) => {
  const push = fakePush();
  const page = await boot({ ...MINE, shifts: [shift({ id: 'f', date: '2026-12-20' })], settings: { notificationPreferences: { shift: { enabled: true, leadMinutes: 60 } } }, ls: { ...MINE.ls, [KEYS.pushDevice]: push.device }, routes: push.routes, init: [fakeNotifications], settle: 2500 });
  expect(push.take().length).toBeGreaterThan(0); // המסלול פעיל
  await interrupt(page); // המשמרות "נעלמו" באמצע שחזור
  await page.evaluate(() => { dispatchEvent(new CustomEvent('salary-shift-changed', { detail: { action: 'upsert', shiftId: 'f' } })); dispatchEvent(new CustomEvent('salary-notification-settings-changed')); });
  await page.waitForTimeout(400);
  expect(push.take()).toEqual([]);
});

test('גם ההחזרה המיידית נכשלת: האפליקציה לא ממשיכה על נתונים חלקיים, והכול חוזר כשהתקלה חולפת', async ({ boot }) => {
  // מרגע כתיבת ההגדרות החדשות כל כתיבה נכשלת, גם אחרי טעינה מחדש
  const jam = k => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (key, v) { if (this === localStorage && sessionStorage.getItem('__fail')) { if (key === k) sessionStorage.setItem('__jam', '1'); if (sessionStorage.getItem('__jam')) throw new DOMException('full', 'QuotaExceededError'); } return real.call(this, key, v); }; };
  const drive = fakeDrive();
  const page = await boot({ ...MINE, ls: { ...MINE.ls, [KEYS.drive]: { connected: true, autoBackup: true } }, routes: drive.routes, init: [[jam, KEYS.settings]] });
  const before = await snapshot(page);
  await arm(page);
  await Promise.all([page.waitForEvent('load'), choose(page)]);
  expect(last(page)).toContain('הנתונים הקודמים שמורים במכשיר');
  await expect(page.locator('#shiftsRecoveryOverlay')).toContainText('עדיין לא הוחזרו', { timeout: 9000 });
  await drive.signIn(page); await page.evaluate(() => backupToDrive(true));
  expect(drive.uploads).toEqual([]);
  await arm(page, false);
  await Promise.all([page.waitForEvent('load'), page.locator('[data-recover="retry"]').click()]);
  await page.waitForTimeout(400);
  expect(await snapshot(page)).toEqual(before);
});
