// נעילת האפליקציה (X4): בזמן נעילה רק כפתור האימות נגיש. בלי נעילה, או אחרי אימות, הכול כרגיל.
const { test, expect, KEYS, stored, storedShifts } = require('../helpers/app');
const { shift, trip } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');
const { fakeNative } = require('../helpers/native');

const LOCK = { [KEYS.lock]: { enabled: true, credentialId: 'AAAA' } };
const locked = (boot, o = {}) => boot({ shifts: [shift({ id: 'mine', notes: 'הערה פרטית' })], settings: { baseRate: '60' }, ...o, ls: { ...LOCK, ...(o.ls || {}) } });
const lock = page => page.locator('#appLockOverlay');
const unlock = page => page.evaluate(() => { startAppUnlockSession(); hideAppLock(); });
const expire = page => page.evaluate(() => sessionStorage.setItem('salaryApp.unlockUntil.v1', '1')); // פג, לפני הבדיקה המחזורית
const snapshot = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)])));
const openSettings = page => page.evaluate(() => { showAppTab('settings'); document.querySelectorAll('details').forEach(d => { d.open = true; }); });
// WebAuthn מדומה: ok קובע אם האימות מצליח
const webAuthn = () => { window.__auth = { ok: false, calls: 0 }; Object.defineProperty(navigator, 'credentials', { value: { get: async () => { window.__auth.calls++; if (!window.__auth.ok) throw new DOMException('no', 'NotAllowedError'); return {}; } } }); };
const focusOrder = async (page, presses) => {
  const seen = new Set();
  for (const key of ['Tab', 'Shift+Tab']) for (let i = 0; i < presses; i++) { await page.keyboard.press(key); seen.add(await page.evaluate(() => document.activeElement === document.body ? '' : document.activeElement.id || document.activeElement.textContent.trim() || document.activeElement.tagName)); }
  seen.delete(''); return [...seen];
};
const BACKUP = JSON.stringify({ app: 'salary-work-hours', backupVersion: 1, data: { shifts: [shift({ id: 'other' })], settings: { baseRate: '99' }, payslips: {} } });
const chooseBackup = page => page.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(BACKUP) });

// לחיצה אמיתית בנקודה, גם אם מסך אחר עולה תוך כדי
const rawClick = async (page, el) => { const b = await el.boundingBox(); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); };

test.describe('בזמן נעילה', () => {
  for (const tab of ['mainDashboard', 'shifts', 'settings']) test(`מקלדת: מהמסך ${tab} אפשר להגיע רק לכפתור האימות`, async ({ boot }) => {
    const page = await locked(boot);
    await page.evaluate(t => { showAppTab(t); document.querySelectorAll('details').forEach(d => { d.open = true; }); }, tab);
    await expect(lock(page)).toBeVisible();
    expect(await focusOrder(page, 15)).toEqual(['unlockAppBtn']);
  });

  test('חלון פתוח מאחורי הנעילה, מגע, קיצורי מקלדת וקורא מסך: הכול חסום', async ({ boot }) => {
    const page = await locked(boot);
    await page.evaluate(() => openShiftModal(false));
    await page.keyboard.press('Escape'); // סוגר חלונות כשהאפליקציה פתוחה
    expect(await page.evaluate(() => document.getElementById('shiftModal').classList.contains('hidden'))).toBe(false);
    for (const [x, y] of [[20, 20], [200, 450], [400, 880]]) {
      expect(await page.evaluate(([a, b]) => document.elementFromPoint(a, b).closest('#appLockOverlay') !== null, [x, y])).toBe(true);
      await page.mouse.click(x, y);
    }
    expect(await focusOrder(page, 6)).toEqual(['unlockAppBtn']);
    expect(await page.locator('body').ariaSnapshot()).not.toMatch(/הגדרות|משמרת/);
  });

  test('גם בדפדפן בלי inert', async ({ boot }) => {
    const page = await locked(boot, { init: [() => { Object.defineProperty(HTMLElement.prototype, 'inert', { set() {}, get() { return false; }, configurable: true }); }] });
    await openSettings(page);
    expect(await page.evaluate(() => document.querySelectorAll('[inert]').length)).toBe(0);
    expect(await focusOrder(page, 15)).toEqual(['unlockAppBtn']);
  });

  test('הדפסה אינה כוללת את התוכן שמאחורי הנעילה', async ({ boot }) => {
    const page = await locked(boot);
    await page.emulateMedia({ media: 'print' });
    const shown = () => page.evaluate(() => [...document.body.children].filter(e => e.getClientRects().length).map(e => e.id || e.tagName));
    expect(await shown()).toEqual(['appLockOverlay']);
    await unlock(page);
    expect(await shown()).toContain('MAIN');
  });

  test('כל פעולה רגישה נחסמת גם בקריאה ישירה, ושום דבר לא משתנה', async ({ boot }) => {
    const drive = fakeDrive({ file: JSON.parse(BACKUP) });
    const page = await locked(boot, { ls: { [KEYS.drive]: { connected: true, autoBackup: true } }, routes: drive.routes });
    await drive.signIn(page);
    const downloads = []; page.on('download', d => downloads.push(d));
    const before = await snapshot(page);
    for (const fn of ['downloadBackupJson', 'resetShiftsOnly', 'resetAllAppData', 'resetAppSettingsOnly', 'resetSalaryRatesOnly', 'disconnectGoogleDrive', 'disableBiometricLock'])
      await page.evaluate(f => window[f](), fn);
    await page.evaluate(() => { requestDriveAccess('restore', true); requestDriveAccess('backup', true); });
    await chooseBackup(page);
    await page.waitForTimeout(300);
    expect(await snapshot(page)).toEqual(before);
    expect(downloads).toEqual([]); expect(drive.requests).toEqual([]);
    expect(page.dialogs.map(d => d.type)).toEqual(['alert']); // רק ההודעה על קובץ הגיבוי; אף חלון אישור
    expect(page.dialogs[0].message).toContain('האפליקציה נעולה');
    await expect(lock(page)).toBeVisible();
  });

  test('ננעלה בזמן שחלון האישור של שחזור או איפוס פתוח: לא מתבצע', async ({ boot }) => {
    const page = await locked(boot);
    await unlock(page);
    const before = await snapshot(page);
    await page.evaluate(() => { window.confirm = () => { clearAppUnlockSession(); return true; }; });
    await chooseBackup(page); await page.waitForTimeout(200);
    await unlock(page);
    await page.evaluate(() => resetAllAppData());
    await page.waitForTimeout(200);
    expect(await snapshot(page)).toEqual(before);
    await expect(lock(page)).toBeVisible();
  });

  test('התוקף פג לפני הבדיקה המחזורית: הלחיצה הראשונה נועלת ולא מגיעה לאפליקציה', async ({ boot }) => {
    const page = await locked(boot, { init: [webAuthn] });
    await unlock(page); await openSettings(page);
    const downloads = []; page.on('download', d => downloads.push(d));
    for (const act of [() => rawClick(page, page.locator('#backupBtn')), async () => { await page.locator('#backupBtn').focus(); await page.keyboard.press('Enter'); }]) {
      await unlock(page); await page.locator('#backupBtn').scrollIntoViewIfNeeded(); await expire(page);
      await act();
      await expect(lock(page)).toBeVisible();
    }
    await unlock(page); await page.locator('#baseRate').focus(); await expire(page);
    await page.keyboard.type('7');
    expect(await page.locator('#baseRate').inputValue()).toBe('60');
    await page.waitForTimeout(200);
    expect(downloads).toEqual([]);
  });

  test('פעולות מהתראה ומהווידג׳ט ממשיכות לעבוד', async ({ boot }) => {
    const today = shift({ id: 'sh', date: '2026-12-16', start: '06:00', end: '15:00', trips: [trip({ id: 't1', plannedStart: '10:30', plannedEnd: '11:38' })] });
    const page = await locked(boot, { shifts: [today], init: [fakeNative({ biometricAuthenticate: { ok: false }, consumeWidgetMutations: { mutations: [{ type: 'start', action: 'start-trip', shiftId: 'sh', tripId: 't1', time: '10:01' }] } })] });
    await page.clock.runFor(1000); await page.waitForTimeout(150);
    await page.evaluate(() => window.__native.listeners.nativeAction?.({ action: 'start-trip', shiftId: 'sh', tripId: 't1' }));
    await page.waitForTimeout(150);
    expect((await storedShifts(page))[0].trips[0].startTime).toBeTruthy();
    await expect(lock(page)).toBeVisible();
  });
});

test.describe('עלייה והמתנה לאימות', () => {
  const noVisibility = () => document.addEventListener('visibilitychange', e => e.stopImmediatePropagation(), true);
  const observe = () => addEventListener('DOMContentLoaded', () => { window.__atLoad = [!document.getElementById('appLockOverlay').classList.contains('hidden'), document.querySelector('main').inert]; });
  const noAnswer = () => { PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable = () => new Promise(() => {}); };

  test('דפדפן: נעול מהרגע הראשון, גם כשבדיקת הביומטריה לא עונה', async ({ boot }) => {
    const page = await locked(boot, { init: [noVisibility, noAnswer, observe] });
    expect(await page.evaluate(() => window.__atLoad)).toEqual([true, true]);
    await expect(lock(page)).toBeVisible();
  });

  test('אנדרואיד: נעול מהרגע הראשון, וכל עוד המערכת ממתינה לאימות', async ({ boot }) => {
    const pending = () => { delete window.PublicKeyCredential; const n = window.Capacitor.Plugins.SalaryNative; n.biometricCheck = n.biometricAuthenticate = () => new Promise(() => {}); };
    const page = await locked(boot, { init: [fakeNative(), pending, noVisibility, observe] });
    expect(await page.evaluate(() => window.__atLoad)).toEqual([true, true]);
    await page.clock.runFor(3000); await page.waitForTimeout(100);
    await expect(lock(page)).toBeVisible();
    expect(await focusOrder(page, 6)).toEqual(['unlockAppBtn']);
  });

  test('הנעילה נקבעת לפני הרינדור הראשון של הנתונים', async ({ boot }) => {
    // נמדד בתוך הכתיבה עצמה, ולא אחרי שהסקריפט הסתיים
    const spy = () => {
      const d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
      Object.defineProperty(Element.prototype, 'innerHTML', { ...d, set(v) { if (window.__lockedAtRender === undefined && String(v).includes('הערה פרטית')) window.__lockedAtRender = document.documentElement.classList.contains('app-locked'); d.set.call(this, v); } });
    };
    const page = await locked(boot, { init: [noVisibility, noAnswer, spy] });
    expect(await page.evaluate(() => window.__lockedAtRender)).toBe(true);
  });

  test('אנדרואיד: כפתור "חזור" בזמן נעילה ממזער, ולא מנווט או סוגר חלונות', async ({ boot }) => {
    const page = await locked(boot, { init: [fakeNative({ biometricAuthenticate: { ok: false } })] });
    await page.evaluate(() => { showAppTab('settings'); openShiftModal(false); });
    const back = () => page.evaluate(() => { window.__native.listeners['App.backButton']({ canGoBack: true }); return [window.__native.count('minimizeApp'), document.getElementById('shiftModal').classList.contains('hidden')]; });
    expect(await back()).toEqual([1, false]);
    await unlock(page);
    expect(await back()).toEqual([1, true]);
  });
});

test.describe('ביטול הנעילה', () => {
  const press = async page => { await openSettings(page); await page.locator('#disableBiometricLock').click(); await page.waitForTimeout(150); };

  test('דפדפן: בלי אימות מוצלח הנעילה נשארת, גם כשהאפליקציה פתוחה', async ({ boot }) => {
    const page = await locked(boot, { init: [webAuthn] });
    await unlock(page); await press(page);
    expect(await page.evaluate(() => window.__auth.calls)).toBeGreaterThan(0);
    expect(page.dialogs).toEqual([]);
    await expect(page.locator('#biometricLockStatus')).toContainText('לא בוטלה');
    expect((await stored(page, KEYS.lock)).enabled).toBe(true);
  });

  test('דפדפן: אימות מוצלח ואישור מבטלים; אימות בלי אישור לא', async ({ boot }) => {
    let answer = false;
    const page = await locked(boot, { init: [webAuthn], dialogs: () => answer });
    await unlock(page); await page.evaluate(() => { window.__auth.ok = true; });
    await press(page);
    expect((await stored(page, KEYS.lock)).enabled).toBe(true);
    answer = true; await press(page);
    expect(await stored(page, KEYS.lock)).toBeNull();
    await page.reload(); await page.waitForTimeout(350);
    await expect(lock(page)).toBeHidden();
  });

  test('אנדרואיד: דורש אימות של המערכת', async ({ boot }) => {
    const page = await locked(boot, { init: [fakeNative({ biometricAuthenticate: { ok: false, reason: 'cancelled' } })] });
    await unlock(page); await press(page);
    expect((await stored(page, KEYS.lock)).enabled).toBe(true);
    await page.evaluate(() => { window.__native.reply.biometricAuthenticate = { ok: true }; });
    await press(page);
    expect(await stored(page, KEYS.lock)).toBeNull();
  });
});

test.describe('אחרי אימות, ובלי נעילה', () => {
  const clean = page => page.evaluate(() => ({ inert: [...document.body.children].filter(e => e.inert).length, hidden: document.documentElement.classList.contains('app-locked') }));

  test('אימות מוצלח פותח את הכול, והפוקוס חוזר למקומו', async ({ boot }) => {
    const page = await locked(boot, { init: [webAuthn] });
    await unlock(page); await openSettings(page);
    await page.locator('#baseRate').focus();
    await page.clock.runFor(5 * 60000 + 16000);
    await expect(lock(page)).toBeVisible();
    await expect(page.locator('#unlockAppBtn')).toBeFocused();
    await page.evaluate(() => { window.__auth.ok = true; });
    await page.keyboard.press('Enter');
    await expect(lock(page)).toBeHidden();
    await expect(page.locator('#baseRate')).toBeFocused();
    expect(await clean(page)).toEqual({ inert: 0, hidden: false });
    expect((await focusOrder(page, 15)).length).toBeGreaterThan(5);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#backupBtn').click()]);
    expect(download.suggestedFilename()).toContain('salary-app-backup');
  });

  test('בלי נעילה מוגדרת: סדר הפוקוס, הגיבוי והמקש Escape עובדים ושום דבר לא חסום', async ({ boot }) => {
    const page = await boot({ shifts: [shift()] });
    expect(await clean(page)).toEqual({ inert: 0, hidden: false });
    expect((await focusOrder(page, 15)).length).toBeGreaterThan(5);
    await page.evaluate(() => openShiftModal(false));
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => document.getElementById('shiftModal').classList.contains('hidden'))).toBe(true);
    await openSettings(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#backupBtn').click()]);
    expect(download.suggestedFilename()).toContain('salary-app-backup');
  });
});
