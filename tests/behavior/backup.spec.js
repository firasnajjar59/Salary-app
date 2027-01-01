// גיבוי ושחזור: קובץ JSON ו-Google Drive מדומה.
const fs = require('fs');
const path = require('path');
const { test, expect, stored, storedShifts, KEYS } = require('../helpers/app');
const { shift, leave, trip, days } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');

const DATA = {
  shifts: [shift({ id: 'a', trips: [trip({ id: 't', startTime: '06:30', endTime: '07:38' })], reports: [{ id: 'r', type: 'אחר', tripId: 't' }], approvals: [{ id: 'p' }], unknownField: 1 }), leave('sick', '2026-12-16', 50, { id: 'b' })],
  settings: { baseRate: '61', rosterDriverName: 'נהג לדוגמה', reportTypes: ['אחר'] },
  ls: {
    [KEYS.payslips]: { '2026-11': { gross: '12000' } }, [KEYS.events]: [{ id: 'e', date: '2026-12-20', title: 'אירוע' }], [KEYS.goal]: '9000',
    [KEYS.leave]: { sickOpening: 40, vacationOpening: 12, asOfDate: '2026-01-01' }, [KEYS.reportTpl]: [{ id: 'x', title: 'ת', text: 'ט' }],
  },
};
const restore = async (page, body) => {
  await page.evaluate(() => showAppTab('settings'));
  await page.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)) });
  await page.waitForTimeout(700);
};
const payloadOf = page => page.evaluate(() => buildBackupPayload());

test.describe('קובץ גיבוי', () => {
  test('ההורדה יוצרת קובץ עם השם והמבנה הקיימים', async ({ boot }) => {
    const page = await boot(DATA);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('backupBtn').click())]);
    expect(dl.suggestedFilename()).toBe('salary-app-backup-2026-12-16.json');
    const p = JSON.parse(fs.readFileSync(await dl.path(), 'utf8'));
    expect(p).toMatchObject({ app: 'salary-work-hours', backupVersion: 1, shiftCount: 2 });
    expect(Object.keys(p.data).sort()).toEqual(['appMode', 'calendarPrefs', 'ddTables', 'fonts', 'leaveBalance', 'netGoal', 'payslips', 'personalEvents', 'reportTemplates', 'settings', 'shifts', 'theme']);
    expect(p.data.shifts).toEqual(DATA.shifts);
  });

  test('גיבוי ושחזור במכשיר אחר מחזירים את כל הנתונים', async ({ boot }) => {
    const source = await boot(DATA);
    const payload = await payloadOf(source);
    const target = await boot({ shifts: days('2026-10-01', 3) });
    await restore(target, payload);
    expect(target.dialogs.map(d => d.type)).toEqual(['confirm', 'alert']);
    const again = await payloadOf(target);
    expect(again.data).toEqual(payload.data);
    expect(target.errors).toEqual([]);
  });

  test('קובץ לא תקין נדחה בלי לגעת בנתונים', async ({ boot }) => {
    const page = await boot(DATA);
    const good = await payloadOf(page);
    for (const bad of ['לא JSON', {}, { ...good, app: 'other' }, { ...good, backupVersion: 2 }, { ...good, data: { ...good.data, shifts: {} } }, { ...good, data: { ...good.data, settings: [] } }]) await restore(page, bad);
    expect(page.dialogs.every(d => d.type === 'alert')).toBe(true);
    expect(page.dialogs).toHaveLength(6);
    expect(await storedShifts(page)).toEqual(DATA.shifts);
  });

  test('ביטול השחזור משאיר את הנתונים', async ({ boot }) => {
    const page = await boot({ ...DATA, dialogs: () => false });
    const p = await payloadOf(page);
    await restore(page, { ...p, data: { ...p.data, shifts: [] } });
    expect(await storedShifts(page)).toEqual(DATA.shifts);
  });

  test('גיבוי ישן בלי השדות שנוספו מאוחר יותר משוחזר', async ({ boot }) => {
    const page = await boot(DATA);
    await restore(page, { app: 'salary-work-hours', backupVersion: 1, data: { shifts: [{ id: 'o', date: '2024-01-02', start: '06:00', end: '14:00' }], settings: { baseRate: '50' }, payslips: {} } });
    expect((await storedShifts(page)).map(s => s.id)).toEqual(['o']);
    expect(await stored(page, KEYS.events)).toEqual(DATA.ls[KEYS.events]); // מה שלא בגיבוי נשאר
    expect(page.errors).toEqual([]);
  });
});

test.describe('Google Drive', () => {
  const DEVICE = 'dev_test';
  const meta = o => ({ [KEYS.device]: DEVICE, [KEYS.drive]: { connected: true, autoBackup: true, lastBackupAt: '2026-12-16T07:30:00.000Z', ...o } });
  const cloud = (n, sourceDeviceId = DEVICE) => ({ app: 'salary-work-hours', backupVersion: 1, sourceDeviceId, sourcePlatform: 'בדיקה', shiftCount: n, data: { shifts: days('2026-10-01', n), settings: {}, payslips: {} } });

  test('גיבוי ראשון יוצר קובץ ומעלה את כל הנתונים', async ({ boot }) => {
    const drive = fakeDrive();
    const page = await boot({ ...DATA, ls: { ...DATA.ls, ...meta({}) }, routes: drive.routes });
    await drive.signIn(page);
    await page.evaluate(() => backupToDrive(false));
    expect(drive.created).toMatchObject({ name: 'salary-app-backup.json', parents: ['appDataFolder'] });
    expect(drive.uploads[0].data.shifts).toEqual(DATA.shifts);
    expect(await stored(page, KEYS.drive)).toMatchObject({ connected: true, lastSyncedCloudModifiedAt: '2026-12-16T08:00:05.000Z' });
  });

  test('גיבוי אוטומטי לא דורס: מכשיר ריק, או גיבוי גדול יותר ממכשיר אחר', async ({ boot }) => {
    for (const [local, remote] of [[[], cloud(5)], [days('2026-12-01', 2), cloud(5, 'dev_other')]]) {
      const drive = fakeDrive({ file: remote });
      const page = await boot({ shifts: local, ls: meta({}), routes: drive.routes });
      await drive.signIn(page);
      await page.evaluate(() => backupToDrive(true));
      expect.soft(drive.uploads).toHaveLength(0);
      await expect.soft(page.locator('#cloudBackupStatus')).toContainText('גיבוי אוטומטי הושהה');
    }
  });

  test('גיבוי ידני במצב של סיכון שואל, וביטול עוצר', async ({ boot }) => {
    const drive = fakeDrive({ file: cloud(5, 'dev_other') });
    const page = await boot({ shifts: days('2026-12-01', 2), ls: meta({}), routes: drive.routes, dialogs: () => false });
    await drive.signIn(page);
    await page.evaluate(() => backupToDrive(false));
    expect(page.dialogs[0].message).toContain('הגנה מדריסת גיבוי');
    expect(drive.uploads).toHaveLength(0);
    page.answer = () => true;
    await page.evaluate(() => backupToDrive(false));
    expect(drive.uploads[0].data.shifts).toHaveLength(2);
  });

  test('גיבוי רגיל מאותו מכשיר מתעדכן בלי שאלות', async ({ boot }) => {
    const drive = fakeDrive({ file: cloud(2) });
    const page = await boot({ shifts: days('2026-12-01', 3), ls: meta({}), routes: drive.routes });
    await drive.signIn(page);
    await page.evaluate(() => backupToDrive(true));
    expect(drive.uploads[0].data.shifts).toHaveLength(3);
    expect(page.dialogs).toEqual([]);
  });

  test('שחזור מהענן מחליף את הנתונים אחרי אישור', async ({ boot }) => {
    const drive = fakeDrive({ file: cloud(5) });
    const page = await boot({ shifts: days('2026-12-01', 2), ls: meta({}), routes: drive.routes });
    await drive.signIn(page);
    await Promise.all([page.waitForEvent('load'), page.evaluate(() => restoreFromDrive()).catch(() => {})]);
    expect(await storedShifts(page)).toHaveLength(5);
    expect(drive.uploads).toHaveLength(0);
  });

  test('כשהגיבוי האוטומטי כבוי לא נשלחת בקשה', async ({ boot }) => {
    const drive = fakeDrive({ file: cloud(2) });
    const page = await boot({ shifts: days('2026-12-01', 3), ls: meta({ autoBackup: false }), routes: drive.routes });
    await drive.signIn(page);
    await page.evaluate(() => backupToDrive(true));
    expect(drive.requests).toEqual([]);
  });
});
