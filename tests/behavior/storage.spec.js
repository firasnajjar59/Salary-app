// LocalStorage: מפתחות, תאימות לאחור, הגדרות ואיפוסים.
const { test, expect, stored, storedShifts, set, calc, money, KEYS } = require('../helpers/app');
const { shift, leave, trip, days, DD_TABLES } = require('../helpers/data');

const read = (page, ids) => page.evaluate(l => Object.fromEntries(l.map(i => [i, document.getElementById(i).value])), ids);

test.describe('טעינת נתונים', () => {
  test('שמות המפתחות לא השתנו', async ({ boot }) => {
    const page = await boot();
    // שינוי שם של מפתח מנתק משתמשים קיימים מהנתונים שלהם
    const names = await page.evaluate(() => ({
      shifts: KEY_SHIFTS, settings: KEY_SETTINGS, payslips: KEY_PAYSLIPS, ddTables: KEY_DD_TABLES, ddPrev: KEY_DD_TABLES_PREV, ddVersion: KEY_DD_SERVER_VERSION,
      mode: APP_MODE_KEY, drive: KEY_DRIVE_BACKUP, device: KEY_DRIVE_DEVICE_ID, lock: BIOMETRIC_LOCK_KEY, events: PERSONAL_EVENTS_KEY, calPrefs: CALENDAR_PREFS_KEY,
      leave: APP_LEAVE_BAL_KEY, goal: APP_GOAL_KEY, theme: APP_THEME_KEY, fonts: APP_FONT_KEY, reportTpl: APP_REPORT_TPL_KEY, viewMode: SHIFTS_VIEW_KEY,
      activeMonth: KEY_ACTIVE_MONTH, anim: APP_ANIM_KEY, preTrip: PRE_TRIP_NOTIF_SENT_KEY,
    }));
    for (const [k, v] of Object.entries(names)) expect.soft(v, k).toBe(KEYS[k]);
  });

  test('פתיחה לא משנה משמרות תקינות', async ({ boot }) => {
    const list = [shift({ trips: [trip()], extra: { a: 1 } }), leave('sick', '2026-12-16', 50), shift({ date: '2025-02-02' })];
    const page = await boot({ shifts: list });
    for (const t of ['mainDashboard', 'shifts', 'summary']) await page.evaluate(x => showAppTab(x), t);
    expect(await storedShifts(page)).toEqual(list);
  });

  test('משמרת ישנה בלי השדות החדשים נטענת ומחושבת', async ({ boot }) => {
    const page = await boot({ shifts: [{ id: 'old', date: '2024-05-06', start: '06:00', end: '15:00', breakMin: 0, notes: '', dayType: 'auto' }] });
    await page.evaluate(() => { showAppTab('shifts'); openShiftDetails('old'); });
    expect(await page.evaluate(() => calcShift(shifts[0]).regMin)).toBe(504);
    expect(await page.evaluate(() => shiftLine(shifts[0]))).toBe('red');
    expect(page.errors).toEqual([]);
  });

  test('כפילויות מוחלטות מנוקות בטעינה', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'a' }), shift({ id: 'b' }), shift({ id: 'c', notes: 'שונה' })] });
    expect((await storedShifts(page)).map(s => s.id)).toEqual(['a', 'c']);
  });

  test('כניסה ראשונה: בלי נתונים ובלי שגיאות, עם מסך בחירת מצב', async ({ boot }) => {
    const page = await boot({ seed: false });
    expect(page.errors).toEqual([]);
    expect(await page.evaluate(() => shifts.length)).toBe(0);
    await expect(page.locator('#appModeOnboardingModal')).toBeVisible();
  });

  test('הגדרות פגומות לא מפילות את האפליקציה', async ({ boot }) => {
    const page = await boot({ shifts: [shift()], ls: { [KEYS.settings]: '{פגום', [KEYS.events]: '{{', [KEYS.payslips]: 'x', [KEYS.leave]: '[' } });
    expect(page.errors).toEqual([]);
    expect(await page.evaluate(() => [shifts.length, readStoredSettings()])).toEqual([1, {}]);
  });
});

test.describe('הגדרות', () => {
  test('שמירה דרך הכפתור, טעינה מחדש, ושדות לא מוכרים נשמרים', async ({ boot }) => {
    const page = await boot({ settings: { baseRate: '58', unknownFuture: { a: 1 }, notificationPreferences: { shift: { enabled: true, leadMinutes: 30 } } } });
    await page.evaluate(() => showAppTab('settings'));
    await set(page, { baseRate: '62.5', nightPct: '28' });
    await page.evaluate(() => document.getElementById('saveSettings').click());
    expect(await stored(page, KEYS.settings)).toMatchObject({ baseRate: '62.5', nightPct: '28', unknownFuture: { a: 1 }, notificationPreferences: { shift: { enabled: true, leadMinutes: 30 } } });
    await page.reload(); await page.waitForTimeout(350);
    expect(await read(page, ['baseRate', 'nightPct'])).toEqual({ baseRate: '62.5', nightPct: '28' });
  });

  test('תלוש שהוזן נשמר לפי חודש', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-01', 3) });
    await page.evaluate(() => showAppTab('payslip'));
    await set(page, { payslipMonth: '2026-12' });
    await page.evaluate(() => { renderPayslipComparison(); document.querySelector('.payslip-input[data-key="gross"]').value = '1600'; savePayslipData(); });
    expect(await stored(page, KEYS.payslips)).toEqual({ '2026-12': { gross: '1600' } });
  });
});

test.describe('איפוסים', () => {
  const ls = { [KEYS.payslips]: { '2026-12': { gross: '1' } }, [KEYS.events]: [{ id: 'e', date: '2026-12-15', title: 'אירוע' }], [KEYS.theme]: { mode: 'dark' } };

  test('איפוס תעריפים לא נוגע במשמרות ובהגדרות אחרות', async ({ boot }) => {
    const list = days('2026-12-01', 2);
    const page = await boot({ shifts: list, settings: { baseRate: '80', rosterDriverName: 'נהג לדוגמה' }, ls });
    await page.evaluate(() => resetSalaryRatesOnly());
    expect(await stored(page, KEYS.settings)).toMatchObject({ baseRate: '55', rosterDriverName: 'נהג לדוגמה' });
    expect(await storedShifts(page)).toEqual(list);
  });

  test('איפוס הגדרות אפליקציה שומר משמרות, תעריפים ותלושים', async ({ boot }) => {
    const list = days('2026-12-01', 2);
    const page = await boot({ shifts: list, settings: { baseRate: '80' }, ls });
    await page.evaluate(() => resetAppSettingsOnly());
    expect((await stored(page, KEYS.settings)).baseRate).toBe('80');
    expect(await storedShifts(page)).toEqual(list);
    expect(await stored(page, KEYS.payslips)).toEqual(ls[KEYS.payslips]);
    expect(await stored(page, KEYS.events)).toEqual(ls[KEYS.events]);
  });

  test('מחיקת משמרות שומרת הגדרות ותלושים', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-01', 2), settings: { baseRate: '80' }, ls });
    await page.evaluate(() => resetShiftsOnly());
    expect(await storedShifts(page)).toEqual([]);
    expect((await stored(page, KEYS.settings)).baseRate).toBe('80');
    expect(await stored(page, KEYS.payslips)).toEqual(ls[KEYS.payslips]);
  });

  test('איפוס מלא מוחק את נתוני המשתמש', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-01', 2), settings: { baseRate: '80' }, ls });
    await Promise.all([page.waitForEvent('load'), page.evaluate(() => resetAllAppData()).catch(() => {})]);
    await page.waitForTimeout(350);
    for (const k of ['payslips', 'events', 'theme', 'mode']) expect.soft(await stored(page, KEYS[k]), k).toBe(null);
    expect(await page.evaluate(() => [shifts.length, document.getElementById('baseRate').value])).toEqual([0, '55']);
  });

  test('ביטול בחלון האישור לא משנה דבר', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-01', 2), settings: { baseRate: '80' }, ls, dialogs: () => false });
    const snap = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
    const before = await snap();
    await page.evaluate(() => { resetSalaryRatesOnly(); resetAppSettingsOnly(); resetShiftsOnly(); resetAllAppData(); });
    expect(await snap()).toBe(before);
    expect(page.dialogs).toHaveLength(4);
  });
});

test.describe('נעילה ביומטרית', () => {
  const lock = { [KEYS.lock]: { enabled: true, credentialId: 'AAAA' } };

  test('מסך הנעילה מוצג בפתיחה ונעלם כשיש חלון פתיחה בתוקף', async ({ boot }) => {
    const page = await boot({ shifts: [shift()], ls: lock });
    await expect(page.locator('#appLockOverlay')).toBeVisible();
    await page.evaluate(() => startAppUnlockSession());
    await page.reload(); await page.waitForTimeout(350);
    await expect(page.locator('#appLockOverlay')).toBeHidden();
  });

  test('בלי הגדרת נעילה אין מסך נעילה', async ({ boot }) => {
    const page = await boot();
    await expect(page.locator('#appLockOverlay')).toBeHidden();
  });
});
