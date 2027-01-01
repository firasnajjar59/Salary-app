// השוואת דוח הנוכחות של החברה לרישום באפליקציה.
const { test, expect, storedShifts } = require('../helpers/app');
const { leave, days } = require('../helpers/data');

// השורות נכתבות ביד לפי השעות, ולא נגזרות מחישוב האפליקציה
const row = (date, o = {}) => ({ date, start: '06:00', end: '15:00', total: 9, regular: 8.4, ot125: 0.6, ot150: 0, sat225: 0, night25: 0, ...o });
const compare = (page, rows, month = '2026-12') => page.evaluate(([r, m]) => CompanyCompare.compareCompanyReportToApp(CompanyCompare.parseCompanyReportJson(JSON.stringify({ month: m, rows: r })), shifts, calcShift), [rows, month]);

test.describe('השוואה', () => {
  test('דוח זהה: הכול תואם', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-06', 3) });
    const r = await compare(page, ['2026-12-06', '2026-12-07', '2026-12-08'].map(d => row(d)));
    expect(r.items.map(i => i.status)).toEqual(['match', 'match', 'match']);
    expect(r.counts).toMatchObject({ match: 3, diffs: 0 });
    expect(r.totals.delta.total).toBe(0);
  });

  test('חוסר, עודף, יום חסר, יום מיותר ויום שטרם דווח', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-06', 5) });
    const r = await compare(page, [ // 08 חסר, 01 מיותר, 10 אחרי הדיווח האחרון
      row('2026-12-01'), row('2026-12-06', { total: 8, regular: 8, ot125: 0, end: '14:00' }), row('2026-12-07', { total: 10, ot125: 1.6, end: '16:00' }), row('2026-12-09'),
    ]);
    expect(r.items.map(i => [i.date, i.status])).toEqual([['2026-12-01', 'extra_company'], ['2026-12-06', 'company_short'], ['2026-12-07', 'company_over'], ['2026-12-08', 'missing_company'], ['2026-12-09', 'match'], ['2026-12-10', 'pending']]);
    // "חוסר" סופר גם את היום החסר, ו"עודף" גם את היום המיותר
    expect(r.lastReportedDate).toBe('2026-12-09');
    expect(r.counts).toMatchObject({ companyShort: 2, companyOver: 2, missingCompany: 1, extraCompany: 1, match: 1, pending: 1 });
  });

  test('יום מחלה שדווח כחופשה מסומן כפער', async ({ boot }) => {
    const page = await boot({ shifts: [leave('sick', '2026-12-06', 50)] });
    const r = await compare(page, [{ date: '2026-12-06', activity: 'חופשה', leaveType: 'vacation', leavePct: 100, total: 8, regular: 8 }]);
    expect(r.items[0].status).not.toBe('match');
    expect(r.items[0].reasons.join(' ')).toContain('מחלה');
  });
});

test.describe('קריאת הדוח', () => {
  test('JSON בתוך טקסט, שמות שדות חלופיים וחודש לפי רוב השורות', async ({ boot }) => {
    const page = await boot();
    const r = await page.evaluate(() => CompanyCompare.parseCompanyReportJson('הנה:\n```json\n{"days":[{"day":"2026-12-06","in":"6:00","out":"14:00","totalHours":"8:30","hours125":1.5},{"date":"07/12/2026","start":"06:00","end":"14:00","total":8},{"date":"2026-11-30","total":8}]}\n```'));
    expect(r.month).toBe('2026-12');
    expect(r.rows[0]).toMatchObject({ date: '2026-12-06', start: '06:00', end: '14:00', total: 8.5, ot125: 1.5 });
    expect(r.rows.map(x => x.date)).toEqual(['2026-12-06', '2026-12-07', '2026-11-30']);
  });

  test('ההשוואה לא משנה את המשמרות', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-06', 3) });
    const before = await storedShifts(page);
    await page.evaluate(() => { showAppTab('companyComparePage'); CompanyCompare.applyLoadedReport(CompanyCompare.parseCompanyReportJson('{"month":"2026-12","rows":[{"date":"2026-12-06","start":"06:00","end":"13:00","total":7,"regular":7}]}')); });
    await page.waitForTimeout(200);
    await expect(page.locator('#companyComparePage')).toContainText('06/12');
    expect(await storedShifts(page)).toEqual(before);
    expect(page.errors).toEqual([]);
  });
});
