// ממצא D2: גיבוי ב-Google Drive לא נדרס בנתונים ריקים, פגומים, ישנים או חלקיים בלי אישור מפורש.
// Drive מדומה ברמת הרשת. בדיקה מול Drive אמיתי היא ידנית (docs/OPEN-TASKS.md, T-17).
const { test, expect, KEYS, stored, storedShifts } = require('../helpers/app');
const { shift, days } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');
const { fakeNative } = require('../helpers/native');

const MINE = 'dev_test', T0 = '2026-12-16T07:00:00.000Z';
const cloud = (shifts, o = {}) => ({ app: 'salary-work-hours', backupVersion: 1, exportedAt: T0, sourceDeviceId: MINE, sourcePlatform: 'בדיקה', shiftCount: shifts.length, data: { shifts, settings: {}, payslips: {} }, ...o });
// המכשיר מסונכרן עם הגיבוי שבענן, אלא אם נאמר אחרת
const SYNCED = { connected: true, autoBackup: true, lastBackupAt: '2026-12-16T07:00:01.000Z', lastSyncedCloudModifiedAt: T0 };
async function start(boot, { file = null, local = days('2026-12-01', 3), meta = {}, ls = {}, on, ...o } = {}) {
  const drive = fakeDrive({ file, on });
  const page = await boot({ shifts: local, ls: { [KEYS.device]: MINE, [KEYS.drive]: { ...SYNCED, ...meta }, ...ls }, routes: drive.routes, ...o });
  await drive.signIn(page);
  return { drive, page };
}
const auto = page => page.evaluate(() => backupToDrive(true).then(r => (r ? 'uploaded' : 'skipped'), e => e.message));
const manual = page => page.evaluate(() => backupToDrive(false).then(r => (r ? 'uploaded' : 'skipped'), e => e.message));
const status = page => page.locator('#cloudBackupStatus');
const edit = page => page.evaluate(() => { const n = (window.__n = (window.__n || 0) + 1); applyDispatcherShifts([{ date: `2027-03-0${n}`, start: '06:00', end: '14:00', dayType: 'regular' }]); });
const reloadAfter = async (page, drive, fn, arg) => {
  await Promise.all([page.waitForEvent('load'), page.evaluate(fn, arg)]);
  await page.waitForTimeout(400); await drive.signIn(page); page.dialogs.length = 0;
};
// הגיבוי האוטומטי מושהה בלי לשאול; הידני שואל, ביטול לא משנה דבר, ואישור מעלה וחוזר לשגרה
async function expectGuarded(page, drive, text = 'גיבוי אוטומטי הושהה') {
  const before = JSON.stringify(drive.file), uploads = drive.uploads.length;
  page.dialogs.length = 0;
  expect(await auto(page)).toBe('skipped');
  expect(page.dialogs).toEqual([]);
  await expect(status(page)).toContainText(text);
  page.answer = () => false;
  expect(await manual(page)).toBe('skipped');
  expect(page.dialogs.at(-1).message).toContain('הגנה מדריסת גיבוי');
  expect(JSON.stringify(drive.file)).toBe(before);
  page.answer = () => true;
  expect(await manual(page)).toBe('uploaded');
  expect(drive.files.some(f => JSON.stringify(f.content) === before)).toBe(true); // גם אחרי אישור, הגיבוי הקודם נשאר בענן
  await edit(page);
  page.dialogs.length = 0;
  expect(await auto(page)).toBe('uploaded');
  expect(page.dialogs).toEqual([]);
  expect(drive.uploads).toHaveLength(uploads + 2);
}

test.describe('הנתונים במכשיר כבר אינם המשך של הגיבוי', () => {
  const big = cloud(days('2026-10-01', 30));
  test('איפוס מלא, ואז משמרת אחת', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: big, local: days('2026-10-01', 30) });
    await reloadAfter(page, drive, () => resetAllAppData());
    expect(await stored(page, KEYS.drive)).toMatchObject({ connected: true, autoBackup: true }); // החיבור נשמר
    await page.evaluate(() => applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]));
    await expectGuarded(page, drive);
  });
  test('מחיקת כל המשמרות, ואז משמרת אחת', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: big, local: days('2026-10-01', 30) });
    await page.evaluate(() => resetShiftsOnly());
    await page.evaluate(() => applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]));
    await expectGuarded(page, drive);
  });
  test('שחזור של קובץ גיבוי ישן, גם עם יותר משמרות מאשר בענן', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 3)) });
    await reloadAfter(page, drive, p => { restoreBackupFromFile(new File([JSON.stringify(p)], 'b.json')); }, cloud(days('2026-01-01', 40)));
    expect(await storedShifts(page)).toHaveLength(40);
    await expectGuarded(page, drive);
  });
  test('נתונים פגומים, "התחל עם רשימה ריקה", ואז משמרת אחת', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: big, local: undefined, ls: { [KEYS.shifts]: '[{"id":"a"' } });
    await reloadAfter(page, drive, () => { runRecoveryAction('empty'); });
    await page.evaluate(() => applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]));
    await page.evaluate(() => saveDriveBackupMeta({ autoBackup: true }));
    await expectGuarded(page, drive);
  });
});

test.describe('הגיבוי בענן השתנה מאז הסנכרון האחרון', () => {
  test('אותו מזהה מכשיר (טלפון משוכפל), גיבוי חדש יותר עם פחות משמרות', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 2)), meta: { lastSyncedCloudModifiedAt: '2026-12-15T07:00:00.000Z', lastBackupAt: '2026-12-15T07:00:00.000Z' } });
    await expectGuarded(page, drive);
  });
  test('מכשיר אחר, פחות משמרות, ושעון המכשיר הזה מקדים', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 2), { sourceDeviceId: 'dev_other' }), meta: { lastSyncedCloudModifiedAt: '2026-12-15T07:00:00.000Z', lastBackupAt: '2026-12-16T09:00:00.000Z' } });
    await expectGuarded(page, drive);
  });
  test('חיבור מגרסה ישנה: גיבוי של מכשיר אחר, או חדש יותר מהגיבוי האחרון מכאן', async ({ boot }) => {
    for (const [o, lastBackupAt] of [[{ sourceDeviceId: 'dev_other' }, T0], [{}, '2026-12-15T07:00:00.000Z'], [{}, undefined]]) {
      const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 2), o), meta: { lastSyncedCloudModifiedAt: undefined, lastBackupAt } });
      await expectGuarded(page, drive);
    }
  });
  test('מכשיר אחר שהעלה באותו רגע בדיוק אינו מזוהה כהעלאה שלנו', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 2), { sourceDeviceId: 'dev_other' }), meta: { lastSyncedCloudModifiedAt: '2026-12-15T07:00:00.000Z', lastUploadExportedAt: T0 } });
    await expectGuarded(page, drive);
  });
  test('חשבון Google אחר שכבר יש בו גיבוי', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 2)), meta: { lastSyncedCloudModifiedAt: '2026-12-16T06:00:00.000Z' } });
    await expectGuarded(page, drive);
  });
  test('מכשיר אחר כתב בזמן הבדיקה, או בזמן שחלון האישור פתוח', async ({ boot }) => {
    const other = cloud(days('2026-11-01', 9), { sourceDeviceId: 'dev_other' });
    const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 3)) });
    await page.exposeFunction('otherDeviceWrites', () => drive.otherWrites(other));
    await page.evaluate(() => { const real = inspectDriveBackupFile; inspectDriveBackupFile = async f => { const r = await real(f); await otherDeviceWrites(); return r; }; });
    expect(await auto(page)).toBe('skipped');
    expect(drive.file).toEqual(other);
    expect(await manual(page)).toContain('השתנה בינתיים');
    expect(drive.file).toEqual(other);
    expect(drive.uploads).toHaveLength(0);
  });
  test('גיבוי ראשון בשני מכשירים יחד: הקובץ שנוצר בינתיים לא נדרס', async ({ boot }) => {
    const other = cloud(days('2026-11-01', 9), { sourceDeviceId: 'dev_other' });
    const { page, drive } = await start(boot, { meta: { lastSyncedCloudModifiedAt: undefined, lastBackupAt: undefined } });
    let lists = 0;
    drive.on = async (kind, route) => { if (kind === 'list' && ++lists === 1) { await route.fulfill({ json: { files: [] }, headers: { 'access-control-allow-origin': '*' } }); drive.otherWrites(other); return true; } };
    expect(await auto(page)).toBe('skipped');
    expect(drive.file).toEqual(other);
    expect(drive.created).toBeUndefined();
  });
});

test.describe('הגיבוי בענן או הנתונים במכשיר אינם קריאים', () => {
  for (const [name, file] of [['JSON קטוע', '{"app":"salary-work-hours","data":{"shifts":[{'], ['גרסת גיבוי חדשה שלא מוכרת', cloud(days('2026-12-01', 3), { backupVersion: 2 })], ['מבנה חסר', { hello: 1 }]])
    test(`בענן: ${name}`, async ({ boot }) => {
      const { page, drive } = await start(boot, { file });
      await expectGuarded(page, drive);
    });
  for (const [name, ls] of [['תלושים', { [KEYS.payslips]: '{"2026-10":{"net"' }], ['אירועים אישיים', { [KEYS.events]: '[{' }], ['משמרת בלי תאריך', { [KEYS.shifts]: [...days('2026-12-01', 3), { id: 'x' }] }]])
    test(`במכשיר: ${name}. הגיבוי התקין לא נדרס בגיבוי חסר`, async ({ boot }) => {
      const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 3)), ls });
      const before = JSON.stringify(drive.file);
      expect(await auto(page)).toBe('skipped');
      page.answer = () => false;
      expect(await manual(page)).toBe('skipped');
      expect(page.dialogs.at(-1).message).toContain('במכשיר פגומים');
      expect(JSON.stringify(drive.file)).toBe(before);
      page.answer = () => true;
      expect(await manual(page)).toBe('uploaded'); // האישור של המשתמש מכריע
    });
});

test.describe('כשל באמצע גיבוי', () => {
  const file = cloud(days('2026-10-01', 9));
  for (const [name, fail] of [['אין רשת', r => r.abort()], ['שגיאת שרת', (r, d) => d.fail(r)], ['ההרשאה פגה', (r, d) => d.fail(r, 401)]])
    for (const step of ['list', 'get', 'upload'])
      test(`${name} בשלב ${step}: הענן לא משתנה, יש הודעה, וניסיון חוזר מצליח בלי שאלות`, async ({ boot }) => {
        const { page, drive } = await start(boot, { file });
        drive.on = async (kind, route) => { if (kind === step) { await fail(route, drive); return true; } };
        expect(await auto(page)).toBe('skipped');
        await drive.signIn(page);
        await page.evaluate(() => { document.getElementById('cloudBackupBtn').click(); });
        await expect.poll(() => page.dialogs.length).toBe(1);
        expect(page.dialogs[0].type).toBe('alert');
        await expect(status(page)).toContainText('הגיבוי לא הושלם');
        expect(drive.file).toEqual(file); expect(drive.uploads).toHaveLength(0); expect(page.errors).toEqual([]);
        drive.on = null; await drive.signIn(page); page.dialogs.length = 0;
        expect(await auto(page)).toBe('uploaded');
        expect(page.dialogs).toEqual([]);
      });
  test('ההעלאה הצליחה אבל התשובה אבדה (פעמיים), או שהאפליקציה נסגרה: הגיבוי מזוהה כשלנו', async ({ boot }) => {
    const { page, drive } = await start(boot, { file });
    drive.on = async (kind, route) => { if (kind === 'upload') { drive.accept(route.request()); await route.abort(); return true; } };
    expect(await auto(page)).toBe('skipped');
    await page.clock.runFor(1000); await edit(page);
    drive.on = async (kind, route) => { if (kind === 'upload') { await route.abort(); return true; } }; // והפעם לא הגיעה
    expect(await auto(page)).toBe('skipped');
    drive.on = null;
    await page.reload(); await page.waitForTimeout(300); await drive.signIn(page);
    expect(await auto(page)).toBe('uploaded');
    expect(page.dialogs).toEqual([]);
  });
  test('איפוס בזמן העלאה: הגיבוי שהגיע לענן לא נדרס אחר כך', async ({ boot }) => {
    const { page, drive } = await start(boot, { file });
    drive.on = async (kind, route) => { if (kind !== 'upload') return; const f = drive.accept(route.request()); drive.on = null; await page.evaluate(() => { resetShiftsOnly(); }); await drive.created200(route, f); return true; };
    await auto(page);
    await page.evaluate(() => applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]));
    await expectGuarded(page, drive);
  });
  test('קובץ ריק שנשאר מגרסה ישנה שנסגרה באמצע אינו גיבוי: מגבים בלי שאלות', async ({ boot }) => {
    const { page, drive } = await start(boot, { meta: { lastSyncedCloudModifiedAt: undefined, lastBackupAt: undefined } });
    drive.add(null);
    await page.evaluate(() => handleDriveConnected());
    expect(page.dialogs).toEqual([]);
    expect(drive.uploads).toHaveLength(1);
  });
  test('גיבוי נוסף שמתחיל באמצע העלאה ממתין לסופה, בלי שגיאה ובלי שאלות', async ({ boot }) => {
    const { page, drive } = await start(boot, { file });
    const gets = () => drive.requests.filter(r => r === 'GET /drive/v3/files/f1').length;
    drive.on = async kind => {
      // הבדיקה החוזרת של הגיבוי השני, אילו לא המתין, הייתה נופלת אחרי ההעלאה הראשונה
      if (kind === 'list' && gets() >= 2) for (let i = 0; i < 20 && !drive.uploads.length; i++) await new Promise(r => setTimeout(r, 50));
      if (kind !== 'upload' || drive.second) return;
      drive.second = true;
      await edit(page); await page.evaluate(() => { window.__second = backupToDrive(false).then(() => 'ok', e => e.message); });
      for (let i = 0; i < 10 && gets() < 2; i++) await new Promise(r => setTimeout(r, 50));
    };
    expect(await auto(page)).toBe('uploaded');
    expect(await page.evaluate(() => window.__second)).toBe('ok');
    expect(page.dialogs).toEqual([]); expect(drive.uploads).toHaveLength(2);
  });
  test('קובץ ריק שנוצר בטעות לצד הגיבוי אינו מסתיר אותו', async ({ boot }) => {
    const { page, drive } = await start(boot, { file });
    drive.on = async (kind, route) => { if (kind === 'list') { await route.fulfill({ json: { files: [{ id: 'f0', modifiedTime: '2026-12-16T07:30:00.000Z', size: '0' }, { id: 'f1', modifiedTime: drive.modifiedTime, size: '900' }] }, headers: { 'access-control-allow-origin': '*' } }); return true; } };
    await reloadAfter(page, drive, () => { restoreFromDrive(); });
    expect(drive.requests.filter(r => r.startsWith('GET /drive/v3/files/'))).toEqual(['GET /drive/v3/files/f1']);
    expect(await storedShifts(page)).toHaveLength(9);
  });
});

test('אנדרואיד: הגיבוי היומי האוטומטי מושהה בשקט אחרי איפוס, וממשיך כשהנתונים הם המשך של הגיבוי', async ({ boot }) => {
  for (const [lastSyncedCloudModifiedAt, uploads] of [['', 0], [T0, 1]]) {
    const native = [fakeNative({ googleDriveAuth: { ok: true, accessToken: 'test', expiresIn: 3600 } })];
    const { page, drive } = await start(boot, { file: cloud(days('2026-10-01', 9)), meta: { lastSyncedCloudModifiedAt, lastBackupAt: '2026-12-10T07:00:00.000Z' }, init: native });
    await page.evaluate(() => { driveAccessToken = ''; maybeRunDailyCloudBackup(); });
    await expect(status(page)).toContainText(uploads ? 'הגיבוי הושלם' : 'גיבוי אוטומטי הושהה');
    expect(drive.uploads).toHaveLength(uploads); expect(page.dialogs).toEqual([]);
  }
});

test.describe('מה שלא משתנה', () => {
  test('כל המשמרות נמחקו אחת אחת: המכשיר ריק, ולכן הגיבוי האוטומטי עדיין מושהה', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 3)), local: [] });
    expect(await auto(page)).toBe('skipped');
    expect(drive.uploads).toHaveLength(0);
  });
  test('מחיקה של רוב המשמרות במכוון מגובה בלי שאלות', async ({ boot }) => {
    const all = days('2026-10-01', 30);
    const { page, drive } = await start(boot, { file: cloud(all), local: all });
    await page.evaluate(() => { shifts = shifts.slice(0, 1); localStorage.setItem(KEY_SHIFTS, JSON.stringify(shifts)); });
    expect(await auto(page)).toBe('uploaded');
    expect(drive.file.data.shifts).toHaveLength(1);
    expect(page.dialogs).toEqual([]);
  });
  test('חיבור מלפני שנשמר זמן הגיבוי בענן ממשיך לעבוד, עם גיבוי ישן בלי מזהה מכשיר', async ({ boot }) => {
    for (const o of [{}, { sourceDeviceId: undefined, sourcePlatform: undefined, exportedAt: undefined }]) {
      const { page, drive } = await start(boot, { file: cloud(days('2026-12-01', 3), o), meta: { lastSyncedCloudModifiedAt: undefined } });
      expect(await auto(page)).toBe('uploaded');
      expect(page.dialogs).toEqual([]);
      expect(drive.uploads).toHaveLength(1);
    }
  });
  test('אחרי שחזור מהענן של גיבוי ממכשיר אחר, הגיבוי האוטומטי ממשיך', async ({ boot }) => {
    const { page, drive } = await start(boot, { file: cloud(days('2026-11-01', 9), { sourceDeviceId: 'dev_other' }), meta: { lastSyncedCloudModifiedAt: '2026-12-15T07:00:00.000Z' } });
    await reloadAfter(page, drive, () => { restoreFromDrive(); });
    expect(await auto(page)).toBe('uploaded');
    expect(drive.file.data.shifts).toHaveLength(9);
    expect(page.dialogs).toEqual([]);
  });
  test('איפוס, ואז שחזור מהענן: הכול חוזר והגיבוי האוטומטי ממשיך', async ({ boot }) => {
    const all = days('2026-10-01', 30);
    const { page, drive } = await start(boot, { file: cloud(all), local: all });
    await reloadAfter(page, drive, () => resetAllAppData());
    await reloadAfter(page, drive, () => { handleDriveConnected(); });
    expect(await storedShifts(page)).toHaveLength(30);
    expect(await auto(page)).toBe('uploaded');
    expect(page.dialogs).toEqual([]);
  });
});

test('חיבור כשאין רשת אינו מציג את הגיבוי שבענן כריק', async ({ boot }) => {
  const { page, drive } = await start(boot, { file: cloud(days('2026-10-01', 9)) });
  drive.on = async (kind, route) => { if (kind === 'get') { await route.abort(); return true; } };
  expect(await page.evaluate(() => handleDriveConnected().then(() => 'ok', e => e.message))).not.toBe('ok');
  await expect(status(page)).not.toContainText('0 משמרות');
});
test('ננעלה בזמן בדיקת הגיבוי: אין חלון אישור ואין דריסה', async ({ boot }) => {
  const { page, drive } = await start(boot, { file: cloud(days('2026-10-01', 9)), meta: { lastSyncedCloudModifiedAt: '' } });
  await page.evaluate(() => { requireUnlocked = () => false; });
  expect(await manual(page)).toContain('נעולה');
  expect(page.dialogs).toEqual([]); expect(drive.uploads).toHaveLength(0);
});
