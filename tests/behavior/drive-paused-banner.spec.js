// אזהרה במסך הראשי כשהגיבוי האוטומטי ל-Google Drive מושהה. Drive מדומה.
const { test, expect, KEYS, stored, storedShifts } = require('../helpers/app');
const { days } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');

const T0 = '2026-12-16T07:00:00.000Z';
const cloud = (n, o = {}) => ({ app: 'salary-work-hours', backupVersion: 1, exportedAt: T0, sourceDeviceId: 'dev_other', sourcePlatform: '<b>אחר</b>', shiftCount: n, data: { shifts: days('2026-10-01', n), settings: {}, payslips: {} }, ...o });
const META = { connected: true, autoBackup: true, lastBackupAt: T0, lastSyncedCloudModifiedAt: '' };
async function start(boot, { file = cloud(9), meta = {}, ls = {}, local = days('2026-12-16', 2) } = {}) {
  const drive = fakeDrive({ file });
  const page = await boot({ shifts: local, ls: { [KEYS.device]: 'dev_test', [KEYS.drive]: { ...META, ...meta }, ...ls }, routes: drive.routes });
  await drive.signIn(page);
  return { page, drive };
}
const banner = page => page.locator('[data-drive-paused]:visible');
const auto = page => page.evaluate(() => backupToDrive(true));

test('מופיעה כשהגיבוי מושהה, בשני המסכים הראשיים, ונשארת אחרי פתיחה מחדש', async ({ boot }) => {
  const { page } = await start(boot);
  await expect(banner(page)).toHaveCount(0);
  await auto(page);
  await expect(banner(page)).toHaveCount(1);
  await expect(banner(page)).toContainText('הגיבוי האוטומטי מושהה');
  await expect(banner(page)).toContainText('בענן יש גיבוי עם 9 משמרות');
  await expect(banner(page)).toContainText('הוא לא נדרס');
  await page.reload(); await page.waitForTimeout(300);
  for (const tab of ['todayDashboard', 'mainDashboard']) {
    await page.evaluate(t => showAppTab(t), tab);
    await expect(page.locator(`#${tab} [data-drive-paused]`)).toBeVisible();
  }
  await page.evaluate(() => showAppTab('shifts'));
  await expect(banner(page)).toHaveCount(0);
  expect(page.dialogs).toEqual([]); expect(page.errors).toEqual([]);
});

test('במצב שכר בלבד מופיעה במסך הבית', async ({ boot }) => {
  const { page } = await start(boot, { ls: { [KEYS.mode]: 'salary' } });
  await auto(page);
  await expect(page.locator('#mainDashboard [data-drive-paused]')).toBeVisible();
});

test('"גבה עכשיו" שואל; ביטול משאיר את האזהרה, ואישור מגבה ומסיר אותה', async ({ boot }) => {
  const { page, drive } = await start(boot);
  await auto(page);
  page.answer = () => false;
  await banner(page).getByRole('button', { name: 'גבה עכשיו' }).click();
  await expect.poll(() => page.dialogs.length).toBe(1);
  expect(page.dialogs[0].message).toContain('הגנה מדריסת גיבוי');
  await expect(banner(page)).toHaveCount(1);
  expect(drive.uploads).toHaveLength(0);
  page.answer = () => true;
  await banner(page).getByRole('button', { name: 'גבה עכשיו' }).click();
  await expect(banner(page)).toHaveCount(0);
  expect(drive.uploads).toHaveLength(1);
});

test('"שחזר מהענן" משחזר ומסיר את האזהרה', async ({ boot }) => {
  const { page } = await start(boot);
  await auto(page);
  await Promise.all([page.waitForEvent('load'), banner(page).getByRole('button', { name: 'שחזר מהענן' }).click()]);
  await page.waitForTimeout(300);
  expect(await storedShifts(page)).toHaveLength(9);
  await expect(banner(page)).toHaveCount(0);
});

test('הסיבה מוסברת: גיבוי לא קריא (בלי כפתור שחזור), ונתונים פגומים במכשיר', async ({ boot }) => {
  const a = await start(boot, { file: '{"app":"salary' });
  await auto(a.page);
  await expect(banner(a.page)).toContainText('לא ניתן לקרוא את הגיבוי שבענן');
  await expect(banner(a.page).getByRole('button')).toHaveText(['גבה עכשיו']);
  const b = await start(boot, { file: cloud(1), meta: { lastSyncedCloudModifiedAt: T0 }, ls: { [KEYS.payslips]: '{"x"' } });
  await auto(b.page);
  await expect(banner(b.page)).toContainText('חלק מהנתונים במכשיר פגומים');
  await expect(banner(b.page)).toContainText('(משמרת אחת מ־');
});

test('לא מופיעה כשהגיבוי האוטומטי כבוי או מנותק, ולא בגלל כשל רשת', async ({ boot }) => {
  const { page, drive } = await start(boot);
  drive.on = async (kind, route) => { await route.abort(); return true; };
  await auto(page);
  await expect(banner(page)).toHaveCount(0);
  drive.on = null;
  await auto(page);
  await expect(banner(page)).toHaveCount(1);
  await page.evaluate(() => saveDriveBackupMeta({ autoBackup: false }));
  await expect(banner(page)).toHaveCount(0);
  await page.evaluate(() => saveDriveBackupMeta({ autoBackup: true }));
  await expect(banner(page)).toHaveCount(1);
  await page.evaluate(() => disconnectGoogleDrive());
  await page.evaluate(() => saveDriveBackupMeta({ connected: true, autoBackup: true }));
  await expect(banner(page)).toHaveCount(0);
});

test('בחיבור לחשבון: מתעדכנת לפי הגיבוי שבחשבון הזה', async ({ boot }) => {
  for (const local of [days('2026-12-16', 2), []]) {
    const { page, drive } = await start(boot, { local });
    page.answer = () => false; // במכשיר ריק מוצע לשחזר
    await page.evaluate(() => handleDriveConnected());
    await expect(banner(page)).toContainText('9 משמרות');
    drive.file = null; drive.exists = false; // חשבון אחר, בלי גיבוי
    await page.evaluate(() => handleDriveConnected());
    await expect(banner(page)).toHaveCount(0);
    expect((await stored(page, KEYS.drive)).paused).toBe(null);
  }
});

test('ערך שמור פגום אינו מוצג כ-HTML ואינו שובר את המסך', async ({ boot }) => {
  for (const paused of ['x', { reason: 'other', shifts: '<img src=x onerror=1>', at: '<b>1</b>' }]) {
    const { page } = await start(boot, { meta: { paused } });
    expect(await page.locator('[data-drive-paused] img, [data-drive-paused] b').count()).toBe(0);
    expect(page.errors).toEqual([]);
  }
});
