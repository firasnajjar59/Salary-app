// אזהרת "חשד לכפילות": מסמנת בלבד. אף משמרת לא נמחקת, לא מאוחדת ולא מוחרגת מהשכר.
const { test, expect, storedShifts } = require('../helpers/app');
const { shift, leave, trip } = require('../helpers/data');

const settings = { baseRate: '60', travelPerDay: '16' };
const R = { reports: [{ id: 'r', type: 'אחר', description: 'x', eventTime: '08:00' }] };
const T = { trips: [trip({ id: 't', startTime: '07:00', endTime: '08:00' })] };
const D = '2026-12-15';
const pair = () => [shift({ id: 'a', ...T }), shift({ id: 'b', ...R })];
const groups = page => page.evaluate(() => suspectedDuplicateGroups().map(g => g.map(s => s.id).sort()));
const lines = (page, ym = '2026-12') => page.evaluate(m => duplicateWarningLines(shifts.filter(s => s.date.startsWith(m))).map(x => x.replace(/[\u200e\u200f\u00a0]/g, '').replace(/ +/g, ' ')), ym);
const go = (page, tab, ym = '2026-12') => page.evaluate(([t, m]) => { setActiveAppMonth(m); showAppTab(t); }, [tab, ym]);
const split = (o = {}) => shift({ dayType: 'split', start: '06:00', end: '18:00', splitEnd1: '10:00', splitStart2: '14:00', splitEnd2: '18:00', ...o });

const CASES = {
  'אותן שעות': [[shift({ id: 'a', ...T }), shift({ id: 'b', ...R })], [['a', 'b']]],
  'חפיפה חלקית': [[shift({ id: 'a', start: '06:00', end: '12:00' }), shift({ id: 'b', start: '11:59', end: '18:00' })], [['a', 'b']]],
  'אחת בתוך השנייה': [[shift({ id: 'a', start: '06:00', end: '18:00' }), shift({ id: 'b', start: '08:00', end: '09:00' })], [['a', 'b']]],
  'אותו יום בלי חפיפה': [[shift({ id: 'a', start: '05:00', end: '09:00' }), shift({ id: 'b', start: '15:00', end: '20:00' })], []],
  'אחת מתחילה בדיוק כשהקודמת נגמרת': [[shift({ id: 'a', start: '06:00', end: '12:00' }), shift({ id: 'b', start: '12:00', end: '18:00' })], []],
  'לילה מול בוקר למחרת, חופפות': [[shift({ id: 'a', start: '22:00', end: '06:30' }), shift({ id: 'b', date: '2026-12-16', start: '06:00', end: '14:00' })], [['a', 'b']]],
  'לילה מול בוקר למחרת, בלי חפיפה': [[shift({ id: 'a', start: '22:00', end: '06:00' }), shift({ id: 'b', date: '2026-12-16', start: '06:00', end: '14:00' })], []],
  'בוקר ולילה באותו תאריך': [[shift({ id: 'a', start: '05:00', end: '13:00' }), shift({ id: 'b', start: '22:00', end: '06:00' })], []],
  'שתי משמרות לילה זהות': [[shift({ id: 'a', start: '22:00', end: '06:00', ...T }), shift({ id: 'b', start: '22:00', end: '06:00', ...R })], [['a', 'b']]],
  'סוף חודש ותחילת הבא, חופפות': [[shift({ id: 'a', date: '2026-12-31', start: '22:00', end: '06:30' }), shift({ id: 'b', date: '2027-01-01', start: '05:00', end: '12:00' })], [['a', 'b']]],
  'משמרת בהפסקת הפיצול': [[split({ id: 'a' }), shift({ id: 'b', start: '10:30', end: '13:30' })], []],
  'משמרת שחופפת לחלק השני של הפיצול': [[split({ id: 'a' }), shift({ id: 'b', start: '13:00', end: '15:00' })], [['a', 'b']]],
  'פיצול שלא חזרו ממנו': [[split({ id: 'a', end: '10:00', splitStart2: '', splitEnd2: '', splitDidNotReturn: true }), shift({ id: 'b', start: '14:00', end: '18:00' })], []],
  'שלוש בשרשרת: הראשונה והאחרונה לא חופפות': [[shift({ id: 'a', start: '06:00', end: '10:00' }), shift({ id: 'b', start: '09:00', end: '14:00' }), shift({ id: 'c', start: '13:00', end: '18:00' })], [['a', 'b', 'c']]],
  'ארוכה אחת שמכסה שתיים נפרדות': [[shift({ id: 'a', start: '05:00', end: '17:00' }), shift({ id: 'b', start: '06:00', end: '08:00' }), shift({ id: 'c', start: '10:00', end: '12:00' })], [['a', 'b', 'c']]],
  'שתי קבוצות נפרדות': [[shift({ id: 'a', start: '05:00', end: '09:00' }), shift({ id: 'b', start: '06:00', end: '08:00' }), shift({ id: 'c', start: '12:00', end: '16:00' }), shift({ id: 'd', start: '13:00', end: '17:00' })], [['a', 'b'], ['c', 'd']]],
  'שני ימי מחלה': [[leave('sick', D, 50, { id: 'a', ...R }), leave('sick', D, 50, { id: 'b', notes: 'x' })], [['a', 'b']]],
  'שני ימי חופשה': [[leave('vacation', D, 100, { id: 'a' }), leave('vacation', D, 100, { id: 'b', notes: 'x' })], [['a', 'b']]],
  'מחלה וחופשה באותו תאריך': [[leave('sick', D, 50, { id: 'a' }), leave('vacation', D, 100, { id: 'b' })], [['a', 'b']]],
  'ימי מחלה רצופים': [[leave('sick', D, 50, { id: 'a' }), leave('sick', '2026-12-16', 50, { id: 'b' })], []],
  'מחלה ומשמרת עבודה באותו תאריך': [[leave('sick', D, 50, { id: 'a' }), shift({ id: 'b' })], []],
  'משמרת של 24 שעות נספרת בשכר ולכן נבדקת': [[shift({ id: 'a', start: '08:00', end: '08:00' }), shift({ id: 'b', start: '20:00', end: '23:00' })], [['a', 'b']]],
  'משמרת בלי שעת סיום': [[shift({ id: 'a', end: '' }), shift({ id: 'b' })], []],
};

test('מה מסומן ומה לא', async ({ boot }) => {
  const page = await boot({ settings });
  for (const [name, [list, expected]] of Object.entries(CASES)) for (const order of [list, [...list].reverse()]) {
    await page.evaluate(l => { shifts = l; }, order);
    expect.soft((await groups(page)).sort(), name).toEqual(expected);
  }
  expect(page.errors).toEqual([]);
});

test.describe('סכום ההפרש', () => {
  const amount = async (page, list, ym) => { await page.evaluate(l => { shifts = l; }, list); return lines(page, ym); };

  test('זהות בשעות ובשכר: ההפרש שווה לסיכום בלי הכפולה, כולל נסיעות, תקרה ושלוש רשומות', async ({ boot }) => {
    const page = await boot({ settings });
    expect(await amount(page, pair())).toEqual(['ב-15/12 יש שתי משמרות עם שעות חופפות, ושתיהן נספרות בשכר. אם אחת מהן כפולה, הברוטו גבוה ב-578₪.']);
    for (const list of [pair(), [...pair(), shift({ id: 'c', notes: 'x' })], [shift({ id: 'n1', start: '22:00', end: '06:00', ...T }), shift({ id: 'n2', start: '22:00', end: '06:00', ...R })], [leave('sick', D, 50, { id: 'a', ...R }), leave('sick', D, 50, { id: 'b', notes: 'x' })], [leave('vacation', D, 100, { id: 'a', ...R }), leave('vacation', D, 100, { id: 'b', notes: 'x' })]]) {
      const r = await page.evaluate(l => { shifts = l; const g = suspectedDuplicateGroups()[0]; return [duplicateExcess(g, shifts), dashboardTotalsForList(shifts).gross - dashboardTotalsForList([shifts[0]]).gross]; }, list);
      expect(r[0]).toBeGreaterThan(1); expect(r[0]).toBeCloseTo(r[1], 6);
    }
    expect((await amount(page, [...pair(), shift({ id: 'c', notes: 'x' })]))[0]).toContain('יש 3 משמרות עם שעות חופפות, וכולן נספרות בשכר. אם רק אחת מהן נכונה, הברוטו גבוה ב-1,157₪.');
  });

  test('כשהתשובה תלויה באיזו רשומה נכונה, או שאין תעריף: אזהרה בלי סכום', async ({ boot }) => {
    const page = await boot({ settings });
    const noAmount = {
      'חפיפה חלקית': [shift({ id: 'a', start: '06:00', end: '12:00' }), shift({ id: 'b', start: '10:00', end: '18:00' })],
      'תוספת רק באחת': [shift({ id: 'a' }), shift({ id: 'b', bonus: '50' })],
      'הפסקה שונה': [shift({ id: 'a' }), shift({ id: 'b', breakMin: '30' })],
      'מחלה וחופשה': [leave('sick', D, 50, { id: 'a' }), leave('vacation', D, 100, { id: 'b' })],
      'מחלה באחוז שונה': [leave('sick', D, 50, { id: 'a' }), leave('sick', D, 100, { id: 'b' })],
      'שלוש, אחת שונה': [...pair(), shift({ id: 'c', start: '08:00', end: '16:00' })],
    };
    for (const [name, list] of Object.entries(noAmount)) {
      const out = await amount(page, list);
      expect.soft(out, name).toHaveLength(1); expect.soft(out[0], name).not.toContain('₪'); expect.soft(out[0], name).toMatch(/נספר(ות|ים) בשכר\.$/);
    }
    const zero = await boot({ shifts: [leave('sick', D, 0, { id: 'a', ...R }), leave('sick', D, 0, { id: 'b', notes: 'x' })], settings });
    expect((await lines(zero))[0]).not.toContain('₪');
  });

  test('מעבר חודש: האזהרה בשני החודשים, בלי סכום, והסינון מציג את שתי הרשומות', async ({ boot }) => {
    const page = await boot({ settings, now: '2026-12-31T10:00:00+02:00', shifts: [shift({ id: 'a', date: '2026-12-31', start: '22:00', end: '06:30' }), shift({ id: 'b', date: '2027-01-01', start: '05:00', end: '12:00' })] });
    for (const ym of ['2026-12', '2027-01']) {
      expect(await lines(page, ym)).toEqual(['ב-31/12 וב-01/01 יש שתי משמרות עם שעות חופפות, ושתיהן נספרות בשכר.']);
      await go(page, 'summary', ym);
      await expect(page.locator('#sumHero .pay-check:visible')).toHaveCount(2);
      await page.locator('#sumDupBanner button').click();
      await expect(page.locator('#shiftList .pill-warning:has-text("חשד לכפילות")')).toHaveCount(2);
    }
    expect(await lines(page, '2026-11')).toEqual([]);
  });
});

const visibleChecks = (page, key) => page.locator(`[data-pay-check="${key}"]:not(.hidden)`);

test('סיכום: הסימון ליד הנטו והברוטו, והכפתור מוביל לרשומות; מחיקת אחת מסירה הכול', async ({ boot }) => {
  const page = await boot({ settings, shifts: [...pair(), shift({ id: 'ok', date: '2026-12-13' })] });
  await go(page, 'summary');
  await expect(visibleChecks(page, 'summary')).toHaveCount(4);
  await expect(page.locator('#sumHero .pay-check:visible')).toHaveCount(2);
  await expect(page.locator('#breakdown .pay-check')).toHaveCount(2);
  await expect(page.locator('#sumDupBanner')).toContainText('ייתכן שסכום השכר שגוי');
  await page.evaluate(() => { document.getElementById('shiftDdSearch').value = 'DD99'; document.getElementById('shiftSearchAllMonths').checked = true; });
  await page.locator('#sumDupBanner button').click();
  await expect(page.locator('#shifts')).toBeVisible();
  expect(await page.evaluate(() => getFilteredShifts().map(s => s.id))).toEqual(['a', 'b']);
  await expect(page.locator('#shiftList .pill-warning:has-text("חשד לכפילות · נספרת בשכר")')).toHaveCount(2);
  await expect(page.locator('#shiftList')).not.toContainText('חפיפה למשמרת קודמת');
  expect(await storedShifts(page)).toHaveLength(3); // שום דבר לא נמחק

  await page.evaluate(() => deleteShift('b', { skipConfirm: true }));
  expect(await groups(page)).toEqual([]);
  await go(page, 'summary');
  await expect(page.locator('#sumDupBanner')).toBeHidden();
  await expect(page.locator('.pay-check:not(.hidden)')).toHaveCount(0);
});

test('תיקון השעות, במקום מחיקה, מסיר את האזהרה', async ({ boot }) => {
  const page = await boot({ settings, shifts: pair() });
  await page.evaluate(() => { editShift('b'); document.getElementById('start').value = '16:00'; document.getElementById('end').value = '20:00'; document.getElementById('addShift').onclick(); });
  await go(page, 'summary');
  await expect(page.locator('#sumDupBanner')).toBeHidden();
  expect(await storedShifts(page)).toHaveLength(2);
});

test('מסך ראשי, יעד, השוואה וגרפים', async ({ boot }) => {
  const page = await boot({ settings, shifts: pair() });
  await page.evaluate(() => { document.getElementById('netGoalInput').value = '9000'; document.getElementById('saveNetGoalBtn').click(); });
  await go(page, 'mainDashboard');
  for (const [key, n] of [['accrued', 1], ['forecast', 2], ['compare', 2], ['history', 2]]) await expect(visibleChecks(page, key), key).toHaveCount(n);
  await expect(page.locator('#netGoalBody .pay-check')).toHaveCount(1);
  await expect(page.locator('#ddStatsBody .pay-check')).toHaveCount(1);
  // משמרות עתידיות כפולות משפיעות על הצפי אבל לא על מה שנצבר
  const future = await boot({ settings, shifts: pair().map(s => ({ ...s, date: '2026-12-28' })) });
  await go(future, 'mainDashboard');
  await expect(visibleChecks(future, 'accrued')).toHaveCount(0); await expect(visibleChecks(future, 'forecast')).toHaveCount(2);
});

test('השוואה לתלוש', async ({ boot }) => {
  const page = await boot({ settings, shifts: pair() });
  await go(page, 'payslip'); await page.evaluate(() => renderPayslipComparison());
  await expect(visibleChecks(page, 'payslip')).toHaveCount(1);
  await expect(page.locator('#payslipDupBanner')).toContainText('578');
  await page.evaluate(() => { setActiveAppMonth('2026-11'); renderPayslipComparison(); });
  await expect(page.locator('#payslipDupBanner')).toBeHidden();
});

test('ייצוא: בדוח החודשי ובסיכום משמרות נבחרות יש אזהרה, ובלי כפילות אין', async ({ boot }) => {
  const report = (page, fn) => page.evaluate(f => { let html = ''; openPdfReportPreview = h => { html = h; }; window.openPdfReportPreview = openPdfReportPreview; setActiveAppMonth('2026-12'); shifts.forEach(s => selectedShiftIds.add(s.id)); f === 'm' ? exportMonthlyPdf() : exportSelectedShiftsSummary(); return html; }, fn);
  const dup = await boot({ settings, shifts: pair() }), ok = await boot({ settings, shifts: [pair()[0]] });
  for (const fn of ['m', 's']) {
    const html = await report(dup, fn);
    expect(html).toContain('ייתכן שסכום השכר שגוי'); expect(html).toContain('578'); expect(html).toContain('· לבדיקה<b>');
    expect(html.match(/חשד לכפילות · נספרת בשכר/g)).toHaveLength(2);
    const clean = await report(ok, fn);
    expect(clean).not.toBe(''); expect(clean).not.toMatch(/לבדיקה|חשד לכפילות|שגוי/);
  }
});

test('בחירה חלקית: אחת מהזוג בלי אזהרה על הסכום; שתיים מתוך שלוש עם אזהרה ובלי סכום', async ({ boot }) => {
  const page = await boot({ settings, shifts: [...pair(), shift({ id: 'c', notes: 'x' })] });
  const report = sel => page.evaluate(ids => { let html = ''; window.openPdfReportPreview = openPdfReportPreview = h => { html = h; }; selectedShiftIds.clear(); ids.forEach(i => selectedShiftIds.add(i)); exportSelectedShiftsSummary(); return html; }, sel);
  expect(await report(['a'])).not.toMatch(/שגוי|לבדיקה/);
  const two = await report(['a', 'b']);
  expect(two).toContain('ייתכן שסכום השכר שגוי'); expect(two).not.toContain('הברוטו גבוה');
  expect(await report(['a', 'b', 'c'])).toContain('הברוטו גבוה');
});

test('טבלה, פרטי משמרת ומחלה: התג והפירוט מופיעים', async ({ boot }) => {
  const page = await boot({ settings, shifts: [...pair(), leave('sick', '2026-12-17', 50, { id: 's1', ...R }), leave('sick', '2026-12-17', 50, { id: 's2', notes: 'x' })] });
  await go(page, 'shifts');
  await expect(page.locator('#shiftList .pill-warning:has-text("חשד לכפילות"):visible')).toHaveCount(4); // גם בכרטיס מכווץ
  await page.evaluate(() => { setShiftsViewMode('table'); });
  await expect(page.locator('.shift-table-row .pay-check:visible')).toHaveCount(4); // גם בשורה מכווצת
  await expect(page.locator('.shift-table-footer .pay-check')).toHaveCount(1);
  await page.evaluate(() => openShiftDetails('s1'));
  await expect(page.locator('#shiftDetailsPage .shift-warnings-box')).toContainText('חשד לכפילות עם');
});

test('האזהרה לא משנה סכומים: הסיכום שווה לחישוב של מנוע השכר על כל המשמרות', async ({ boot }) => {
  const page = await boot({ settings, shifts: pair() });
  await go(page, 'summary');
  expect(await page.evaluate(() => document.getElementById('gross').textContent)).toMatch(/1,173/);
  expect(await page.evaluate(() => monthlyPayrollTotals('2026-12').gross)).toBeCloseTo(1172.5, 2);
});
