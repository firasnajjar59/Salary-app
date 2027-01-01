// באגים ידועים: סכומים שגויים ותצוגת שכר (S1–S11, NEW2). מנוע החישוב עצמו נבדק ב-behavior/payroll.
const { test, expect, calc, money, set } = require('../helpers/app');
const { shift, leave, days } = require('../helpers/data');
const { knownBug } = require('../helpers/known-bug');

const base = shift({ date: '2026-12-15' });
const field = (page, values) => page.evaluate(v => { for (const [k, x] of Object.entries(v)) document.getElementById(k).value = x; }, values);

test('S1: הווידג׳ט מציג נטו בלי נסיעות', async ({ boot }) => {
  const page = await boot({ now: '2026-12-21T10:00:00+02:00', shifts: days('2026-12-01', 20) });
  const r = await page.evaluate(() => ({ widget: getWidgetTileStats().monthlyNetText, app: '₪' + Math.round(estimateNetDetails(dashboardTotalsForList(shifts).gross).net).toLocaleString('he-IL') }));
  expect(r.app).toBe('₪10,421');
  knownBug('S1', { observed: r.widget, today: '₪10,208', fixed: '₪10,421' });
});

test('S2: הקלדת תעריף בהגדרות משנה את השכר לפני שמירה', async ({ boot }) => {
  const page = await boot();
  const before = money((await calc(page, base)).pay);
  await field(page, { baseRate: '100' });
  knownBug('S2', { observed: [before, money((await calc(page, base)).pay)], today: [548.5, 960.25] }); // ההתנהגות הרצויה: החלטה עסקית
});

test('S3: שעת לילה ריקה הופכת את כל השכר ל-0', async ({ boot }) => {
  const page = await boot();
  await field(page, { nightStart: '' });
  knownBug('S3', { observed: await page.evaluate(s => currency(calcShift(s).pay), base), today: await page.evaluate(() => currency(0)), fixed: await page.evaluate(() => currency(548.5)) });
});

test('S4: מילוי תקרות ביטוח לאומי בלבד מאפס את הניכוי', async ({ boot }) => {
  const page = await boot();
  const ni = () => page.evaluate(() => { const n = estimateNetDetails(15000); return [n.nationalInsurance, n.healthInsurance].map(x => Math.round(x * 100) / 100); });
  const normal = await ni();
  expect(normal).toEqual([590.9, 626.06]);
  await field(page, { niReducedUpTo: '7703', niMaxIncome: '51910' });
  knownBug('S4', { observed: await ni(), today: [0, 0], fixed: normal });
});

test('S5: שינוי תעריף מחשב מחדש גם משמרות מהעבר', async ({ boot }) => {
  const old = shift({ date: '2025-03-03' });
  const page = await boot({ shifts: [old] });
  const before = money((await calc(page, old)).pay);
  await field(page, { baseRate: '60' });
  knownBug('S5', { observed: [before, money((await calc(page, old)).pay)], today: [548.5, 594.25] }); // תאריך תחולה: החלטה עסקית
});

test('S6: משמרות של 2027 מחושבות לפי נתוני המס של 2026', async ({ boot }) => {
  const net = [];
  for (const now of ['2026-12-16T10:00:00+02:00', '2027-06-16T10:00:00+03:00']) net.push(await (await boot({ now })).evaluate(() => Math.round(estimateNetDetails(15000).net * 100) / 100));
  knownBug('S6', { observed: net[1] === net[0], today: true }); // ייקבע אחרי אימות נתוני 2027 מול מקור רשמי
});

test('S7: החישוב משנה את המשמרת שקיבל', async ({ boot }) => {
  const page = await boot();
  const keys = await page.evaluate(() => { const s = { id: 'x', date: '2026-12-02', start: '06:00', end: '15:00', extraLoop: true, nightLine2: true }; const a = JSON.stringify(s); calcShift(s); return a === JSON.stringify(s); });
  knownBug('S7', { observed: { unchanged: keys }, today: { unchanged: false }, fixed: { unchanged: true } });
});

test('S8: שדה שעות רגילות ריק מנפח את השכר', async ({ boot }) => {
  const page = await boot();
  await field(page, { regularDailyHours: '' });
  knownBug('S8', { observed: money((await calc(page, base)).pay), today: 760.25, fixed: 548.5 });
});

test('S9: "כמה שווה משמרת" לא מציג את ניכוי קרן ההשתלמות', async ({ boot }) => {
  const page = await boot({ shifts: days('2026-12-01', 10) });
  await page.evaluate(() => showAppTab('mainDashboard'));
  await set(page, { shiftValueDate: '2026-12-15' });
  await page.evaluate(() => { refreshShiftValueDdOptions(); document.getElementById('shiftValueDd').value = 'DD10'; calculateShiftValue(); });
  const text = await page.textContent('#shiftValueResult');
  expect(text).toContain('פנסיה עובד נוספת');
  knownBug('S9', { observed: /השתלמות/.test(text), today: false, fixed: true });
});

test('S10: תוספת מיוחדת מופיעה פעמיים בסיכום החודש', async ({ boot }) => {
  const page = await boot({ shifts: [shift({ extraLoopType: 'full' })] });
  await page.evaluate(() => showAppTab('summary')); await set(page, { monthFilter: '2026-12' });
  const rows = await page.evaluate(() => { const amt = currency(calcShift(shifts[0]).specialPay); return [...document.querySelectorAll('#summary .pr-amt')].filter(x => x.textContent.trim() === amt.trim() || x.textContent.replace(/\s/g, '') === amt.replace(/\s/g, '')).length; });
  knownBug('S10', { observed: rows, today: 2, fixed: 1 });
});

test('S11: בתצוגת שבוע מוצג אחוז שגוי לחופשה ולמחלה', async ({ boot }) => {
  const page = await boot({ shifts: [leave('sick', '2026-12-15', 50, { id: 'k' }), leave('vacation', '2026-12-14', 60, { id: 'v' })] });
  await page.evaluate(() => document.querySelector('[data-cal-view="week"]').click());
  const pct = await page.evaluate(() => [...document.querySelectorAll('.cal-week-sub')].map(x => /\d+%/.exec(x.textContent)?.[0] || null));
  knownBug('S11', { observed: pct, today: ['100%', null], fixed: ['60%', '50%'] });
});

test('NEW2: "שעות רגילות" מוצגות אחרת בסיכום, בתלוש וב-PDF', async ({ boot }) => {
  // 8:24 ביום חול, 8:00 בשבת ב-225%, ו-4:12 יום מחלה ב-50%
  const page = await boot({ shifts: [shift({ id: 'a' }), shift({ id: 'c', date: '2026-12-19', start: '08:00', end: '16:00' }), leave('sick', '2026-12-20', 50, { id: 'd' })] });
  await page.evaluate(() => showAppTab('payslip')); await set(page, { payslipMonth: '2026-12' });
  const payslip = await page.evaluate(() => { renderPayslipComparison(); return document.querySelector('.payslip-input[data-key="regHours"]').closest('tr').cells[1].textContent.match(/[\d.]+/)[0]; });
  await page.evaluate(() => showAppTab('summary')); await set(page, { monthFilter: '2026-12' });
  const summary = await page.evaluate(() => /שעות רגילות \/ תעריף יום\s*([\d:]+)/.exec(document.getElementById('summary').textContent)[1]);
  const pdf = await page.evaluate(() => { exportMonthlyPdf(); return /שעות רגילות\s*([\d:]+)/.exec(new DOMParser().parseFromString(document.getElementById('pdfPreviewFrame').srcdoc, 'text/html').body.textContent)[1]; });
  knownBug('NEW2', { observed: { summary, payslip, pdf }, today: { summary: '8:24', payslip: '12.60', pdf: '20:36' } }); // איזו הגדרה נכונה: החלטה עסקית
});
