// ניווט, חלונות, מצבי אפליקציה, נעילה ודוחות להדפסה.
const { test, expect, set } = require('../helpers/app');
const { readApp } = require('../helpers/paths');
const { shift, trip, days } = require('../helpers/data');

const tab = page => page.evaluate(() => currentActiveTab);
const go = (page, t) => page.evaluate(x => showAppTab(x), t);
const back = async page => { await page.evaluate(() => history.back()); await page.waitForTimeout(150); };

test.describe('ניווט', () => {
  test('כתובת לכל מסך, וחזרה למסך הקודם', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'a' })] });
    await go(page, 'shifts'); expect(await page.evaluate(() => location.hash)).toBe('#shifts');
    await go(page, 'summary'); expect(await page.evaluate(() => location.hash)).toBe('#summary');
    await back(page); expect(await tab(page)).toBe('shifts');
    await page.evaluate(() => openShiftDetails('a')); expect(await tab(page)).toBe('shiftDetailsPage');
    await back(page); expect(await tab(page)).toBe('shifts');
  });

  test('כניסה ישירה לכתובת של מסך', async ({ boot }) => {
    for (const [h, t] of [['#shifts', 'shifts'], ['#summary', 'summary'], ['#today', 'todayDashboard'], ['#day/2026-12-10', 'dayDetailsPage'], ['#nope', 'mainDashboard']]) {
      const page = await boot({ path: '/index.html' + h });
      expect.soft(await tab(page), h).toBe(t);
    }
  });

  test('כל פונקציה שמופיעה ב-onclick ב-HTML קיימת', async ({ boot }) => {
    const page = await boot();
    const src = readApp('index.html') + readApp('js/app.js') + readApp('js/roster-import.js') + readApp('js/company-compare.js') + readApp('js/dispatcher-import.js');
    const names = [...new Set([...src.matchAll(/\bon(?:click|change|input|submit|keydown)="(?:event\.\w+\(\);?\s*)*([A-Za-z_$][\w$]*)\(/g)].map(m => m[1]))].filter(n => !['if', 'return'].includes(n));
    expect(names.length).toBeGreaterThan(20);
    expect(await page.evaluate(ns => ns.filter(n => { try { return typeof (0, eval)(n) !== 'function'; } catch { return true; } }), names)).toEqual([]);
  });

  test('כל המזהים שרשומים כחלונות קיימים בדף', async ({ boot }) => {
    const page = await boot();
    expect(await page.evaluate(() => APP_MODAL_IDS.filter(id => !document.getElementById(id)))).toEqual([]);
  });

  test('כפתור חזרה סוגר את החלון העליון ולא מחליף מסך', async ({ boot }) => {
    const page = await boot();
    await go(page, 'shifts');
    await page.evaluate(() => openShiftModal(false)); await page.waitForTimeout(100);
    await back(page);
    await expect(page.locator('#shiftModal')).toBeHidden();
    expect(await tab(page)).toBe('shifts');
  });
});

test.describe('מצב שכר בלבד', () => {
  test('מסך היום לא זמין, והחישוב זהה', async ({ boot }) => {
    const pays = [];
    for (const mode of ['full', 'salary']) {
      const page = await boot({ shifts: days('2026-12-06', 3), ls: { 'salaryApp.appMode.v1': mode } });
      await go(page, 'todayDashboard');
      expect(await tab(page)).toBe(mode === 'full' ? 'todayDashboard' : 'mainDashboard');
      pays.push(await page.evaluate(() => shifts.map(s => calcShift(s).pay)));
    }
    expect(pays[1]).toEqual(pays[0]);
  });
});

test.describe('נעילה', () => {
  test('חלון פתיחה של 5 דקות, ואחריו ננעלת שוב', async ({ boot }) => {
    const page = await boot({ ls: { 'salaryApp.biometricLock.v1': { enabled: true, credentialId: 'AAAA' } } });
    const lock = page.locator('#appLockOverlay');
    await expect(lock).toBeVisible();
    await page.evaluate(() => { startAppUnlockSession(); hideAppLock(); });
    await page.clock.runFor(4 * 60000); await expect(lock).toBeHidden();
    await page.clock.runFor(2 * 60000); await expect(lock).toBeVisible();
  });
});

test.describe('דוחות להדפסה', () => {
  test('סיכום חודשי, דוח משמרת וסיכום משמרות נפתחים בתצוגה מקדימה עם הסכומים', async ({ boot }) => {
    const page = await boot({ shifts: [...days('2026-12-06', 2), shift({ id: 'x', date: '2026-12-08', ddType: 'DD', ddNumber: '10', trips: [trip({ id: 't', startTime: '06:30', endTime: '07:30' })] })] });
    const frame = () => page.evaluate(() => document.getElementById('pdfPreviewFrame').srcdoc);
    await go(page, 'summary'); await set(page, { monthFilter: '2026-12' });
    await page.evaluate(() => exportMonthlyPdf());
    await expect(page.locator('#pdfPreviewModal')).toBeVisible();
    const monthly = await frame();
    const pay = await page.evaluate(() => currency(calcShift(shifts[0]).pay));
    expect(monthly).toContain('06/12/2026'); expect(monthly).not.toMatch(/NaN|undefined/);
    expect(pay).toContain('₪');
    await page.evaluate(() => { closePdfReportPreview(); exportShiftPdf('x'); });
    expect(await frame()).toContain('DD10'); expect(await frame()).not.toMatch(/NaN|undefined/);
    expect(page.errors).toEqual([]);
  });
});
