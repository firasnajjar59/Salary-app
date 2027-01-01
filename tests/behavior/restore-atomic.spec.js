// שחזור גיבוי כשנתוני המשמרות במכשיר תקינים (D5): הכול או כלום, מקובץ ומ-Drive.
const { test, expect, KEYS, stored, storedShifts } = require('../helpers/app');
const { shift, leave, trip, days } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');
const { fakeNative } = require('../helpers/native');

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
  P.setItem = function (k, v) { if (dead && this === localStorage) return; set.call(this, k, v); if (k === key && armed(this)) dead = true; };
  P.removeItem = function (k) { if (dead && this === localStorage) return; remove.call(this, k); if (k === key && armed(this)) dead = true; };
};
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
      await arm(page, false);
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
  await page.reload(); await page.waitForTimeout(400);
  await expect(page.locator('#shiftsRecoveryOverlay')).toBeVisible(); // לא "רשימה ריקה" שאפשר לשמור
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
    await arm(page, false);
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
