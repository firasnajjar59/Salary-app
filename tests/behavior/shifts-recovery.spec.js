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
const chooseBackup = (page, body = BACKUP) => page.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(body) });
// גיבוי שכותב לכל המפתחות ששחזור יכול לגעת בהם
const backup = data => JSON.stringify({ app: 'salary-work-hours', backupVersion: 1, data: { shifts: [shift({ id: 'restored' })], settings: {}, payslips: {}, ...data } });
const FULL_BACKUP = backup({ settings: { baseRate: '99' }, payslips: { '2026-11': { net: 1 } }, ddTables: {}, personalEvents: [], calendarPrefs: { a: 1 }, theme: { mode: 'light' }, fonts: { a: 1 }, netGoal: 9000, leaveBalance: { a: 1 }, reportTemplates: [], appMode: 'salary' });
const status = page => page.locator('#shiftsRecoveryStatus');
const snapshot = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)])));
// כתיבה למפתח אחד נכשלת, רק כשהבדיקה מפעילה זאת
const failAfterFirstBoot = key => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === key && this === localStorage && sessionStorage.getItem('__fail')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; };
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

  test('אין מקום לעותק: "רשימה ריקה" לא מתבצעת, גם אחרי אישור', async ({ boot }) => {
    const page = await broken(boot, { init: [noRoomForCopy], ls: { [KEYS.drive]: { connected: true, autoBackup: true } } });
    const before = await snapshot(page);
    await button(page, 'empty').click();
    expect(page.dialogs.at(-1).message).toContain('אין מספיק מקום');
    await expect(status(page)).toContainText('שום דבר לא שונה');
    expect(await snapshot(page)).toEqual(before);
  });

  test('שחזור מקובץ גיבוי ישן מחזיר את המשמרות ושומר עותק של הפגומים', async ({ boot }) => {
    const page = await broken(boot);
    await Promise.all([page.waitForEvent('load'), chooseBackup(page)]);
    await expect(overlay(page)).toHaveCount(0);
    expect((await storedShifts(page)).map(s => s.id)).toEqual(['restored']);
    expect(await copies(page)).toEqual([BROKEN]);
  });

  test('אין מקום לעותק: השחזור לא מתבצע ושום מפתח לא משתנה', async ({ boot }) => {
    const page = await broken(boot, { init: [noRoomForCopy], settings: { baseRate: '60' } });
    const before = await snapshot(page);
    await chooseBackup(page, FULL_BACKUP);
    await expect(status(page)).toContainText('אין מספיק מקום');
    expect(page.dialogs.some(d => d.message.includes('הושלם'))).toBe(false);
    expect(await snapshot(page)).toEqual(before);
  });

  // כשל בכל אחת מהכתיבות, כולל האחרונה (המשמרות עצמן)
  for (const key of ['settings', 'payslips', 'ddTables', 'events', 'calPrefs', 'theme', 'fonts', 'goal', 'leave', 'reportTpl', 'mode', 'shifts'])
    test(`כשל באמצע שחזור, בכתיבת ${key}: כל המפתחות חוזרים למצבם הקודם`, async ({ boot }) => {
      const page = await broken(boot, { init: [[failAfterFirstBoot, KEYS[key]]], settings: { baseRate: '60' }, ls: { [KEYS.payslips]: { old: 1 }, [KEYS.ddPrev]: { keep: 1 }, [KEYS.theme]: { mode: 'dark' } } });
      const before = await snapshot(page);
      await page.evaluate(() => sessionStorage.setItem('__fail', '1'));
      await chooseBackup(page, FULL_BACKUP);
      await expect(status(page)).toContainText('כל הנתונים הוחזרו למצבם הקודם');
      await expect(status(page)).toContainText('אין מספיק מקום');
      expect(await snapshot(page)).toEqual(before);
      // אחרי שהתקלה חלפה אפשר לנסות שוב מאותו מסך
      await page.evaluate(() => sessionStorage.removeItem('__fail'));
      await Promise.all([page.waitForEvent('load'), chooseBackup(page, FULL_BACKUP)]);
      expect((await storedShifts(page)).map(s => s.id)).toEqual(['restored']);
      expect((await stored(page, KEYS.settings)).baseRate).toBe('99');
      expect(await copies(page)).toEqual([BROKEN]);
    });

  test('אחסון מלא באמת באמצע השחזור: ההחזרה מצליחה והמקור שלם', async ({ boot }) => {
    const page = await broken(boot, { settings: { baseRate: '60' } });
    // ממלאים את המכסה האמיתית של הדפדפן ומשאירים מקום לעותק, אבל לא לתלושים שבגיבוי
    await page.evaluate(n => { let size = 1 << 20, v = ''; while (size > 64) { try { localStorage.setItem('fill', v + 'x'.repeat(size)); v += 'x'.repeat(size); } catch { size >>= 1; } } localStorage.setItem('fill', v.slice(n)); }, BROKEN.length + 3000);
    const before = await snapshot(page);
    await chooseBackup(page, backup({ payslips: { big: 'y'.repeat(20000) }, settings: { baseRate: '99' } }));
    await expect(status(page)).toContainText('כל הנתונים הוחזרו למצבם הקודם');
    expect(await snapshot(page)).toEqual(before);
  });

  for (const [name, body, message] of [['לא JSON', '{oops', 'לא ניתן לקרוא את קובץ הגיבוי'], ['מבנה זר', '{"app":"other"}', 'אינו תקין'], ['רשומה ריקה', JSON.stringify({ app: 'salary-work-hours', backupVersion: 1, data: { shifts: [null], settings: {}, payslips: {} } }), 'קובץ הגיבוי פגום']])
    test(`קובץ גיבוי פגום (${name}): הודעה מתאימה ושום דבר לא משתנה`, async ({ boot }) => {
      const page = await broken(boot);
      const before = await snapshot(page);
      await chooseBackup(page, body);
      await expect.poll(() => page.dialogs.at(-1)?.message || '').toContain(message);
      expect(await snapshot(page)).toEqual(before);
    });

  const G = 'https://www.googleapis.com/', cors = { 'access-control-allow-origin': '*' };
  const list = JSON.stringify({ files: [{ id: 'f1', name: 'salary-app-backup.json', modifiedTime: '2026-12-16T07:00:00.000Z' }] });
  const media = handler => r => r.request().url().includes('alt=media') ? handler(r) : r.fulfill({ status: r.request().method() === 'OPTIONS' ? 204 : 200, headers: { ...cors, 'access-control-allow-headers': '*' }, contentType: 'application/json', body: r.request().method() === 'OPTIONS' ? '' : list });
  const fail = r => r.fulfill({ status: 500, headers: cors, body: '' });
  for (const [name, handler, message] of [
    ['שגיאת שרת', r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*' } }) : fail(r), 'שגיאה 500'],
    ['אין רשת', r => r.abort(), 'אין חיבור ל-Google Drive'],
    ['ההורדה נכשלה', media(r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*' } }) : fail(r)), 'שגיאה 500'],
    ['קובץ פגום בענן', media(r => r.fulfill({ status: 200, headers: { ...cors, 'access-control-allow-headers': '*' }, body: '{oops' })), 'קובץ הגיבוי בענן אינו תקין'],
  ]) test(`שחזור מ-Drive נכשל (${name}): הודעה על המסך, המקור לא משתנה`, async ({ boot }) => {
    const page = await broken(boot, { ls: { [KEYS.drive]: { connected: true } }, routes: [[G, handler]] });
    await fakeDrive().signIn(page);
    const before = await snapshot(page);
    await button(page, 'drive').click();
    await expect(status(page)).toContainText(message);
    await expect(status(page)).toContainText('לא שונו');
    expect(page.dialogs.at(-1).message).toContain(message);
    expect(page.errors).toEqual([]);
    expect(await snapshot(page)).toEqual(before);
  });

  test('כשל בשמירה אחרי הורדה מ-Drive: כולל פרטי החיבור, הכול חוזר', async ({ boot }) => {
    const drive = fakeDrive({ file: JSON.parse(FULL_BACKUP) });
    const page = await broken(boot, { ls: { [KEYS.drive]: { connected: true } }, routes: drive.routes, init: [[failAfterFirstBoot, KEYS.drive]] });
    await drive.signIn(page);
    const before = await snapshot(page);
    await page.evaluate(() => sessionStorage.setItem('__fail', '1'));
    await button(page, 'drive').click();
    await expect(status(page)).toContainText('כל הנתונים הוחזרו למצבם הקודם');
    expect(await snapshot(page)).toEqual(before);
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

  test('לשונית ישנה לא דורסת נתונים ששוחזרו בינתיים בלשונית אחרת', async ({ boot }) => {
    const stale = await broken(boot);
    const other = await stale.openAnother();
    await Promise.all([other.waitForEvent('load'), chooseBackup(other)]);
    await button(stale, 'empty').click();
    await expect(status(stale)).toContainText('בלשונית אחרת');
    expect((await storedShifts(stale)).map(s => s.id)).toEqual(['restored']);
    await clickAndReload(stale, 'retry');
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

test.describe('נעילה פעילה ונתונים פגומים', () => {
  const LOCK = { [KEYS.lock]: { enabled: true, credentialId: 'AAAA' } };
  const lock = page => page.locator('#appLockOverlay');
  const unlock = page => page.evaluate(() => { startAppUnlockSession(); hideAppLock(); });
  // עוברים במקלדת על כל מה שמקבל פוקוס, בשני הכיוונים
  const focusable = async page => {
    const seen = new Set();
    for (const key of ['Tab', 'Shift+Tab']) for (let i = 0; i < 25; i++) { await page.keyboard.press(key); seen.add(await page.evaluate(() => document.activeElement === document.body ? '' : document.activeElement.dataset.recover || document.activeElement.id || document.activeElement.tagName)); }
    seen.delete(''); return [...seen];
  };
  const expectNothingHappened = async (page, downloads) => {
    await page.waitForTimeout(150);
    expect(downloads).toEqual([]);
    expect(await raw(page)).toBe(BROKEN);
    expect(await copies(page)).toEqual([]);
  };

  test('מקלדת: בזמן נעילה רק כפתור האימות מקבל פוקוס, ואחרי אימות רק מסך ההתאוששות', async ({ boot }) => {
    const page = await broken(boot, { ls: LOCK });
    await expect(lock(page)).toBeVisible(); await expect(overlay(page)).toBeHidden();
    expect(await focusable(page)).toEqual(['unlockAppBtn']);
    await unlock(page);
    await expect(overlay(page)).toBeVisible(); await expect(lock(page)).toBeHidden();
    expect((await focusable(page)).sort()).toEqual(['download', 'empty', 'file', 'retry']);
  });

  test('כל הפעולות חסומות גם בהפעלה ישירה של הכפתורים ושל קלט הקובץ', async ({ boot }) => {
    const downloads = [], choosers = [], drive = fakeDrive({ file: JSON.parse(BACKUP) });
    const page = await broken(boot, { ls: { ...LOCK, [KEYS.drive]: { connected: true } }, routes: drive.routes });
    await drive.signIn(page);
    page.on('download', d => downloads.push(d)); page.on('filechooser', c => choosers.push(c));
    for (const a of ['download', 'file', 'drive', 'empty']) await button(page, a).evaluate(el => el.click());
    await chooseBackup(page);
    await page.evaluate(() => restoreFromDrive().catch(() => {}));
    await expectNothingHappened(page, downloads);
    expect(choosers).toEqual([]);
    expect(page.dialogs.every(d => d.type === 'alert' && d.message.includes('האפליקציה נעולה'))).toBe(true);
    expect(page.dialogs.length).toBeGreaterThanOrEqual(5);
  });

  // בדיקת התמיכה בביומטריה אסינכרונית. גם אם היא לא עונה לעולם, אין רגע שבו ההתאוששות פתוחה.
  // visibilitychange נועל גם הוא, ולכן מנוטרל כאן.
  const noVisibility = () => document.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true);
  const atLoad = () => addEventListener('DOMContentLoaded', () => { const shown = id => { const e = document.getElementById(id); return !!e && !e.classList.contains('hidden'); }; window.__atLoad = [shown('appLockOverlay'), shown('shiftsRecoveryOverlay')]; });
  for (const [name, init] of [
    ['דפדפן', [() => { PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => new Promise(() => {}); }]],
    ['אנדרואיד', [fakeNative({ biometricAuthenticate: { ok: false, reason: 'cancelled' } }), () => { delete window.PublicKeyCredential; window.Capacitor.Plugins.SalaryNative.biometricCheck = () => new Promise(() => {}); }]],
  ]) test(`${name}: נעול כבר בעלייה, גם כשבדיקת הביומטריה לא עונה`, async ({ boot }) => {
    const page = await broken(boot, { ls: LOCK, init: [...init, noVisibility, atLoad] });
    expect(await page.evaluate(() => window.__atLoad)).toEqual([true, false]);
    await expect(lock(page)).toBeVisible(); await expect(overlay(page)).toBeHidden();
    expect(await focusable(page)).toEqual(['unlockAppBtn']);
  });

  test('אנדרואיד: אימות מוצלח פותח את מסך ההתאוששות, אימות שנכשל לא', async ({ boot }) => {
    const page = await broken(boot, { ls: LOCK, init: [fakeNative({ biometricAuthenticate: { ok: false, reason: 'cancelled' } })] });
    await page.clock.runFor(1000); await page.waitForTimeout(100);
    await expect(overlay(page)).toBeHidden();
    await page.evaluate(() => { window.__native.reply.biometricAuthenticate = { ok: true }; });
    await page.locator('#unlockAppBtn').click();
    await expect(overlay(page)).toBeVisible();
  });

  test('נעילה מחדש: פעולה אחרי שפג התוקף נחסמת מיד, והמסך מוסתר', async ({ boot }) => {
    const downloads = [], page = await broken(boot, { ls: LOCK });
    page.on('download', d => downloads.push(d));
    await unlock(page);
    await expect(overlay(page)).toBeVisible();
    await page.evaluate(() => sessionStorage.setItem('salaryApp.unlockUntil.v1', '1')); // פג, לפני הבדיקה המחזורית
    const b = await button(page, 'download').boundingBox(); // לחיצה בנקודה: הנעילה עולה כבר בתחילת הלחיצה
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await expect(overlay(page)).toBeHidden(); await expect(lock(page)).toBeVisible();
    await expectNothingHappened(page, downloads);
  });

  test('נעילה מחדש אחרי חוסר פעילות מסתירה את המסך לבד', async ({ boot }) => {
    const page = await broken(boot, { ls: LOCK });
    await unlock(page);
    await page.clock.runFor(5 * 60 * 1000 + 16000);
    await expect(overlay(page)).toBeHidden(); await expect(lock(page)).toBeVisible();
    expect(await focusable(page)).toEqual(['unlockAppBtn']);
  });

  test('ננעלה בזמן שחלון האישור פתוח: השחזור לא מתבצע', async ({ boot }) => {
    const page = await broken(boot, { ls: LOCK });
    await unlock(page);
    await page.evaluate(() => { window.confirm = () => { clearAppUnlockSession(); return true; }; });
    await chooseBackup(page);
    await expect.poll(() => page.dialogs.at(-1)?.message || '').toContain('האפליקציה נעולה');
    await expectNothingHappened(page, []);
  });
});
