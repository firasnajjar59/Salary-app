// נתוני משמרות פגומים (D1): המקור נשמר, אין גיבוי ואין כתיבה, וההתאוששות היא בבחירת המשתמש.
const fs = require('fs');
const { test, expect, KEYS, stored, storedShifts, set } = require('../helpers/app');
const { shift, days } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');
const { fakeNative } = require('../helpers/native');

const BROKEN = JSON.stringify(days('2026-10-01', 20)).slice(0, -5);
const broken = (boot, o = {}) => boot({ ...o, ls: { [KEYS.shifts]: BROKEN, ...(o.ls || {}) } });
const raw = page => page.evaluate(k => localStorage.getItem(k), KEYS.shifts);
const copies = page => page.evaluate(k => Object.keys(localStorage).filter(x => x.startsWith(k + '.damaged-')).map(x => localStorage.getItem(x)), KEYS.shifts);
const overlay = page => page.locator('#shiftsRecoveryOverlay');
const button = (page, action) => page.locator(`#shiftsRecoveryOverlay [data-recover="${action}"]`);
const clickAndReload = (page, action) => Promise.all([page.waitForEvent('load'), button(page, action).click()]);
// קובץ גיבוי במבנה הישן והמינימלי
const BACKUP = JSON.stringify({ app: 'salary-work-hours', backupVersion: 1, data: { shifts: [shift({ id: 'restored' })], settings: {}, payslips: {} } });
const chooseBackup = page => page.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(BACKUP) });
// אחסון מלא לעותק החירום בלבד (שורד גם רענון)
const noRoomForCopy = () => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (String(k).includes('.damaged-')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; };

test.describe('נתונים תקינים', () => {
  for (const [name, value] of [['אין מפתח', null], ['רשימה ריקה', '[]'], ['null', 'null'], ['משמרות', JSON.stringify([shift()])]])
    test(`${name}: אין מסך התאוששות והשמירה רגילה`, async ({ boot }) => {
      const page = await boot({ ls: { [KEYS.shifts]: value } });
      await expect(overlay(page)).toHaveCount(0);
      expect(await page.evaluate(() => Storage.prototype.setItem.toString())).toContain('[native code]'); // לא נעטף
      await page.evaluate(() => localStorage.setItem(KEY_SHIFTS, '[{"id":"x"}]'));
      expect(await raw(page)).toBe('[{"id":"x"}]');
    });
});

test.describe('נתונים פגומים', () => {
  for (const [name, value] of [['JSON קטוע', BROKEN], ['אובייקט במקום רשימה', '{"shifts":[1]}'], ['טקסט אקראי', 'abc']])
    test(`${name}: מוצגת הודעה והמקור לא משתנה, גם אחרי ניסיון שמירה ורענון`, async ({ boot }) => {
      const page = await boot({ ls: { [KEYS.shifts]: value } });
      await expect(overlay(page)).toBeVisible();
      await expect(overlay(page)).toContainText('הם לא נמחקו ולא שונו');
      await page.evaluate(() => { applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]); resetShiftsOnly(); });
      expect(await raw(page)).toBe(value);
      await page.reload(); await page.waitForTimeout(300);
      expect(await raw(page)).toBe(value);
      expect(await copies(page)).toEqual([]);
      expect(page.errors).toEqual([]);
    });

  test('גם כשהאחסון מלא לגמרי ההודעה מוצגת והמקור נשמר', async ({ boot }) => {
    // האחסון "מתמלא" אחרי שהנתונים הפגומים כבר שמורים: כל כתיבה נכשלת
    const full = () => { if (!sessionStorage.getItem('__full')) return; Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; };
    const page = await broken(boot, { init: [full] });
    await page.evaluate(() => sessionStorage.setItem('__full', '1'));
    await page.reload(); await page.waitForTimeout(300);
    await expect(overlay(page)).toBeVisible();
    expect(await raw(page)).toBe(BROKEN);
  });

  test('הורדה נותנת בדיוק את הנתונים השמורים', async ({ boot }) => {
    const page = await broken(boot);
    const [download] = await Promise.all([page.waitForEvent('download'), button(page, 'download').click()]);
    expect(download.suggestedFilename()).toBe('salary-app-damaged-shifts-2026-12-16.txt');
    expect(fs.readFileSync(await download.path(), 'utf8')).toBe(BROKEN);
    expect(await raw(page)).toBe(BROKEN);
  });

  test('התחלה עם רשימה ריקה: ביטול לא משנה, אישור שומר עותק', async ({ boot }) => {
    let answer = false;
    const page = await broken(boot, { dialogs: () => answer });
    await button(page, 'empty').click();
    expect(await raw(page)).toBe(BROKEN);
    answer = true;
    await clickAndReload(page, 'empty');
    await expect(overlay(page)).toHaveCount(0);
    expect(await storedShifts(page)).toEqual([]);
    expect(await copies(page)).toEqual([BROKEN]);
  });

  test('אין מקום לעותק: נדרש אישור נוסף, וביטול משאיר את המקור', async ({ boot }) => {
    const page = await broken(boot, { init: [noRoomForCopy], dialogs: m => !m.startsWith('אין מקום') });
    await button(page, 'empty').click();
    expect(page.dialogs.map(d => d.message.slice(0, 8))).toEqual(['להתחיל ע', 'אין מקום']);
    expect(await raw(page)).toBe(BROKEN);
    page.answer = () => true;
    await clickAndReload(page, 'empty');
    expect(await storedShifts(page)).toEqual([]);
  });

  test('שחזור מקובץ גיבוי ישן מחזיר את המשמרות ושומר עותק של הפגומים', async ({ boot }) => {
    const page = await broken(boot);
    await Promise.all([page.waitForEvent('load'), chooseBackup(page)]);
    await expect(overlay(page)).toHaveCount(0);
    expect((await storedShifts(page)).map(s => s.id)).toEqual(['restored']);
    expect(await copies(page)).toEqual([BROKEN]);
  });

  test('שחזור כשאין מקום לעותק וביטול: שום דבר לא משתנה ולא מוכרזת הצלחה', async ({ boot }) => {
    const page = await broken(boot, { init: [noRoomForCopy], settings: { baseRate: '60' }, dialogs: m => !m.startsWith('אין מקום') });
    await chooseBackup(page);
    await expect.poll(() => page.dialogs.length).toBe(2);
    await page.waitForTimeout(200);
    expect(page.dialogs.some(d => d.message.includes('הושלם'))).toBe(false);
    expect(await raw(page)).toBe(BROKEN);
    expect((await stored(page, KEYS.settings)).baseRate).toBe('60');
  });

  test('לא נוצר גיבוי: לא ל-Drive (שקט או ידני) ולא לקובץ', async ({ boot }) => {
    const drive = fakeDrive();
    const page = await broken(boot, { ls: { [KEYS.drive]: { connected: true, autoBackup: true } }, routes: drive.routes });
    await drive.signIn(page);
    let downloads = 0; page.on('download', () => downloads++);
    await page.evaluate(async () => { await backupToDrive(true); await backupToDrive(false); downloadBackupJson(); });
    await page.waitForTimeout(200);
    expect(drive.uploads).toEqual([]);
    expect(drive.requests).toEqual([]);
    expect(downloads).toBe(0);
  });

  test('שחזור מ-Google Drive מתוך מסך ההתאוששות', async ({ boot }) => {
    const drive = fakeDrive({ file: JSON.parse(BACKUP) });
    const page = await broken(boot, { ls: { [KEYS.drive]: { connected: true, autoBackup: true } }, routes: drive.routes });
    await drive.signIn(page);
    await clickAndReload(page, 'drive');
    expect((await storedShifts(page)).map(s => s.id)).toEqual(['restored']);
    expect(drive.uploads).toEqual([]);
  });

  test('התחלה ריקה עם Drive מחובר מכבה גיבוי אוטומטי', async ({ boot }) => {
    const page = await broken(boot, { ls: { [KEYS.drive]: { connected: true, autoBackup: true } } });
    await clickAndReload(page, 'empty');
    expect(page.dialogs[0].message).toContain('הגיבוי האוטומטי');
    expect((await stored(page, KEYS.drive)).autoBackup).toBe(false);
  });

  test('מסך הנעילה נשאר מעל מסך ההתאוששות', async ({ boot }) => {
    const page = await broken(boot, { ls: { [KEYS.lock]: { enabled: true, credentialId: 'AAAA' } } });
    await expect(overlay(page)).toBeAttached();
    await expect(page.locator('#appLockOverlay')).toBeVisible();
    const top = await page.evaluate(() => document.elementFromPoint(innerWidth / 2, 20).closest('.app-lock-overlay').id);
    expect(top).toBe('appLockOverlay');
  });

  test('לשונית ישנה לא דורסת נתונים ששוחזרו בינתיים בלשונית אחרת', async ({ boot }) => {
    const stale = await broken(boot);
    const other = await stale.openAnother();
    await Promise.all([other.waitForEvent('load'), chooseBackup(other)]);
    await clickAndReload(stale, 'empty');
    expect((await storedShifts(stale)).map(s => s.id)).toEqual(['restored']);
    await expect(overlay(stale)).toHaveCount(0);
  });

  test('איפוס מלא מוחק גם את עותקי החירום', async ({ boot }) => {
    const page = await boot({ shifts: [shift()], ls: { [KEYS.shifts + '.damaged-1']: 'x' } });
    await Promise.all([page.waitForEvent('load'), page.evaluate(() => resetAllAppData())]);
    expect(await copies(page)).toEqual([]);
  });

  test('אנדרואיד: לא נדרסים ווידג׳טים ותזכורות, ולא נצרך אף תור ממתין', async ({ boot }) => {
    const page = await broken(boot, { init: [fakeNative({ consumeWidgetMutations: { mutations: [{ type: 'start' }] }, consumePendingShare: { hasShare: true, text: 'x' } })] });
    await page.clock.runFor(40000); await page.waitForTimeout(200);
    await page.evaluate(() => { SalaryNativeBridge.syncAll(true); window.__native.listeners.widgetMutationAvailable?.(); window.__native.listeners.nativeAction?.({ action: 'start-trip', shiftId: 'a' }); });
    await page.clock.runFor(2000); await page.waitForTimeout(200);
    const counts = await page.evaluate(() => ['syncLiveState', 'syncAlarms', 'consumeWidgetMutations', 'consumePendingAction', 'consumePendingShare', 'consumePendingDispatcherMessage'].map(n => window.__native.count(n)));
    expect(counts).toEqual([0, 0, 0, 0, 0, 0]);
    await button(page, 'download').click();
    expect(await page.evaluate(() => window.__native.last('saveAndShareFile').content)).toBe(BROKEN);
  });
});
