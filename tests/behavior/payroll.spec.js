// מנוע השכר. הערכים הצפויים חושבו ידנית מתוך הכללים, ולא הועתקו מפלט האפליקציה.
// ברירות המחדל: 55 ₪ לשעה, יום רגיל 8.4 ש', שעתיים ב-125%, לילה 22:00–06:00 ב-25%,
// נסיעות 16 ₪ ליום, אש"ל 29.25 ₪ ליום.
const { test, expect, calc, money, set, KEYS } = require('../helpers/app');
const { shift, leave, days } = require('../helpers/data');

const BASE = 55, DAILY = 16 + 29.25;
const TUE = '2026-12-15', FRI = '2026-12-18', SAT = '2026-12-19';

const CASES = [
  ['יום חול 06:00–15:00', { }, { regMin: 504, ot1Min: 36, ot2Min: 0, nightMin: 0 }, 8.4 * BASE + 0.6 * BASE * 1.25],
  ['יום חול ארוך 06:00–20:00', { end: '20:00' }, { regMin: 504, ot1Min: 120, ot2Min: 216, nightMin: 0 }, 8.4 * BASE + 2 * BASE * 1.25 + 3.6 * BASE * 1.5],
  ['לילה 22:00–06:00 חוצה חצות', { start: '22:00', end: '06:00' }, { regMin: 480, ot1Min: 0, ot2Min: 0, nightMin: 480 }, 8 * BASE + 8 * BASE * 0.25],
  ['בוקר מוקדם 04:00–12:00', { start: '04:00', end: '12:00' }, { regMin: 480, ot1Min: 0, ot2Min: 0, nightMin: 120 }, 8 * BASE + 2 * BASE * 0.25],
  ['ערב 16:00–24:00', { start: '16:00', end: '00:00' }, { regMin: 480, ot1Min: 0, ot2Min: 0, nightMin: 120 }, 8 * BASE + 2 * BASE * 0.25],
  ['הפסקה של 30 דקות מנוכה', { breakMin: '30' }, { regMin: 504, ot1Min: 6, ot2Min: 0, nightMin: 0 }, 8.4 * BASE + 0.1 * BASE * 1.25],
  ['שישי 06:00–15:00', { date: FRI }, { regMin: 0, ot1Min: 120, ot2Min: 420, nightMin: 0 }, 2 * BASE * 1.25 + 7 * BASE * 1.5],
  ['שישי לילה: בלי תוספת לילה', { date: FRI, start: '22:00', end: '06:00' }, { regMin: 0, ot1Min: 120, ot2Min: 360 }, 2 * BASE * 1.25 + 6 * BASE * 1.5],
  ['שבת 08:00–16:00: הכול 225%', { date: SAT, start: '08:00', end: '16:00' }, { regMin: 480, ot1Min: 0, ot2Min: 0, nightMin: 0 }, 8 * BASE * 2.25],
  ['שבת לילה: בלי תוספת לילה', { date: SAT, start: '22:00', end: '06:00' }, { regMin: 480, nightMin: 0 }, 8 * BASE * 2.25],
  ['חג: 150% לכל השעות', { dayType: 'holiday' }, { regMin: 504, ot1Min: 36, ot2Min: 0 }, 9 * BASE * 1.5],
  ['חג בלילה: תוספת לילה נוספת על 150%', { dayType: 'holiday', start: '22:00', end: '06:00' }, { regMin: 480, nightMin: 480 }, 8 * BASE * 1.5 + 8 * BASE * 0.25],
  ['סוג יום שנבחר ידנית גובר על התאריך', { date: SAT, dayType: 'regular' }, { regMin: 504, ot1Min: 36 }, 8.4 * BASE + 0.6 * BASE * 1.25],
];

test.describe('חישוב משמרת בודדת', () => {
  test('ימי חול, לילה, שישי, שבת וחג', async ({ boot }) => {
    const page = await boot();
    for (const [name, fields, minutes, work] of CASES) {
      const c = await calc(page, shift(fields));
      expect.soft(c, name).toMatchObject(minutes);
      expect.soft(money(c.pay), name).toBe(money(work + DAILY));
    }
  });

  test('תוספות: חצי סיבוב, סיבוב מלא, קו לילה ובונוס', async ({ boot }) => {
    const page = await boot();
    const plain = (await calc(page, shift())).pay;
    for (const [fields, extra] of [
      [{ extraLoopType: 'half' }, 80], [{ extraLoopType: 'full' }, 200],
      [{ nightLineType: 'to2' }, 118], [{ nightLineType: 'to3' }, 236], [{ nightLineType: 'over3' }, 295],
      [{ bonus: '50' }, 50], [{ extraLoopType: 'full', nightLineType: 'to2', bonus: '50' }, 368],
    ]) expect.soft(money((await calc(page, shift(fields))).pay - plain), JSON.stringify(fields)).toBe(extra);
  });

  test('שדות תוספת במבנה הישן נקראים נכון', async ({ boot }) => {
    const page = await boot();
    const old = f => ({ id: 'old', date: TUE, start: '06:00', end: '15:00', dayType: 'auto', ...f });
    expect((await calc(page, old({ extraLoop: true }))).extraLoopPay).toBe(200);
    expect((await calc(page, old({ nightLine2: true }))).nightLinePay).toBe(118);
    expect((await calc(page, old({ nightLine3: true }))).nightLinePay).toBe(236);
    expect((await calc(page, old({}))).specialPay).toBe(0);
  });

  test('משמרת מפוצלת: תוספת שעה רק למי שחזר', async ({ boot }) => {
    const page = await boot();
    const split = f => shift({ dayType: 'split', start: '06:00', end: '10:00', splitEnd1: '10:00', splitStart2: '16:00', splitEnd2: '20:00', ...f });
    const back = await calc(page, split());
    expect(back).toMatchObject({ isSplit: true, type: 'regular', workedMinutes: 480, splitBonusMinutes: 60, grossMinutes: 540, splitGapMinutes: 360, splitGapOk: true });
    expect(money(back.pay)).toBe(money(8.4 * BASE + 0.6 * BASE * 1.25 + DAILY));
    const stayed = await calc(page, split({ splitDidNotReturn: true }));
    expect(stayed).toMatchObject({ workedMinutes: 240, splitBonusMinutes: 0, didNotReturn: true });
    expect(money(stayed.pay)).toBe(money(4 * BASE + DAILY));
    expect(await calc(page, split({ splitStart2: '12:00' }))).toMatchObject({ splitGapMinutes: 120, splitGapOk: false });
    // בשישי ובשבת משמרת מפוצלת מחושבת לפי תעריף יום חול
    expect(await calc(page, split({ date: SAT }))).toMatchObject({ type: 'regular', regMin: 504, ot1Min: 36 });
  });

  test('פיצול שעדיין אין לו שעות מסומן כזמני', async ({ boot }) => {
    const page = await boot();
    const c = await calc(page, shift({ dayType: 'split', start: '06:00', end: '20:00' }));
    expect(c).toMatchObject({ isSplit: true, splitProvisional: true });
  });

  test('מחלה וחופשה: לפי שעות היום והאחוז, בלי נסיעות ואש"ל', async ({ boot }) => {
    const page = await boot();
    const full = 8.4 * BASE;
    for (const [type, pct, pay] of [['sick', 0, 0], ['sick', 50, full / 2], ['sick', 100, full], ['vacation', 100, full], ['vacation', 60, full * 0.6]]) {
      const c = await calc(page, leave(type, TUE, pct));
      expect.soft(c, `${type} ${pct}`).toMatchObject({ isLeave: true, leavePayPct: pct, travel: 0, perDiem: 0 });
      expect.soft(money(c.pay), `${type} ${pct}`).toBe(money(pay));
    }
    // בלי אחוז שמור: חופשה 100%, מחלה 0%
    expect((await calc(page, leave('vacation', TUE, null))).leavePayPct).toBe(100);
    expect((await calc(page, leave('sick', TUE, null))).leavePayPct).toBe(0);
  });

  test('ההגדרות השמורות משפיעות על החישוב', async ({ boot }) => {
    const page = await boot({ settings: { baseRate: '60', nightPct: '30', travelPerDay: '20', perDiemPerDay: '0', regularDailyHours: '8', ot125Hours: '1' } });
    const day = await calc(page, shift({ end: '16:00' }));
    expect(money(day.pay)).toBe(money(8 * 60 + 1 * 60 * 1.25 + 1 * 60 * 1.5 + 20));
    expect(money((await calc(page, shift({ start: '22:00', end: '06:00' }))).nightExtra)).toBe(8 * 60 * 0.3);
  });
});

test.describe('סיכומים חודשיים', () => {
  const MIX = () => [
    ...days('2026-12-01', 14), shift({ id: 'n', date: '2026-12-15', start: '22:00', end: '06:00', nightLineType: 'to3' }),
    leave('sick', '2026-12-16', 50, { id: 'sk' }), leave('vacation', '2026-12-17', 100, { id: 'vc' }), shift({ id: 'nov', date: '2026-11-30' }),
  ];

  test('נסיעות: תקרה חודשית, בלי ימי היעדרות, יום אחד נספר פעם אחת', async ({ boot }) => {
    const page = await boot();
    const travel = list => page.evaluate(l => monthlyTravelForShifts(l), list);
    expect(await travel(days('2026-12-01', 10))).toMatchObject({ workDays: 10, uncapped: 160, paid: 160, capReached: false });
    expect(await travel(days('2026-12-01', 20))).toMatchObject({ workDays: 20, uncapped: 320, paid: 315, capReached: true });
    expect(await travel([...days('2026-12-01', 2), leave('sick', '2026-12-03', 50)])).toMatchObject({ workDays: 2, paid: 32 });
    const twice = [shift({ start: '05:00', end: '09:00' }), shift({ start: '15:00', end: '19:00' })];
    expect((await travel(twice)).workDays).toBe(1);
  });

  test('20 משמרות בדצמבר: הברוטו כולל תקרת נסיעות', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-01', 20) });
    const gross = await page.evaluate(() => dashboardTotalsForList(shifts).gross);
    expect(money(gross)).toBe(13431.75);
  });

  test('לוח ראשי, תלוש וניתוח מחזירים אותו ברוטו', async ({ boot }) => {
    const page = await boot({ shifts: MIX() });
    const r = await page.evaluate(() => {
      const list = shifts.filter(s => s.date.startsWith('2026-12'));
      return [dashboardTotalsForList(list).gross, monthlyPayrollTotals('2026-12').gross, analyticsTotalsForMonth('2026-12').gross];
    });
    expect(money(r[1])).toBe(money(r[0]));
    expect(money(r[2])).toBe(money(r[0]));
  });
});

// חודש קטן שחושב ביד, כדי לבדוק כל שורה שהמשתמש רואה ולא רק את הסכום הכולל:
// שלישי 06–15: 8.4×55 + 0.6×68.75 | חמישי 22–06: 8×55 + לילה 8×13.75 + סיבוב 200 | שבת 08–16: 8×55×2.25 | מחלה 50%: 4.2×55
// בכל יום עבודה נסיעות 16 ואש"ל 29.25; בונוס 50. סה"כ 2,660.
test.describe('מה שמוצג במסכים ובדוחות', () => {
  const MONTH = () => [shift({ id: 'a', date: '2026-12-15', bonus: '50' }), shift({ id: 'b', date: '2026-12-17', start: '22:00', end: '06:00', extraLoopType: 'full' }), shift({ id: 'c', date: '2026-12-19', start: '08:00', end: '16:00' }), leave('sick', '2026-12-20', 50, { id: 'd' })];
  const clean = s => s.replace(/[\u200e\u200f\u2066-\u2069\u202a-\u202e]/g, '').replace(/\s+/g, ' ').trim();

  test('השוואת תלוש: כל רכיב', async ({ boot }) => {
    const page = await boot({ shifts: MONTH() });
    await page.evaluate(() => showAppTab('payslip')); await set(page, { payslipMonth: '2026-12' });
    const rows = await page.evaluate(() => { renderPayslipComparison(); return Object.fromEntries([...document.querySelectorAll('#payslipCompareBody tr')].map(r => [r.querySelector('input').dataset.key, r.cells[1].textContent])); });
    expect(Object.fromEntries(Object.entries(rows).map(([k, v]) => [k, clean(v)]))).toEqual({
      regHours: '20.60 ש׳', ot125Hours: '0.60 ש׳', ot150Hours: '0.00 ש׳', saturdayHours: '8.00 ש׳', nightHours: '8.00 ש׳',
      travel: '48 ₪', perDiem: '88 ₪', specialPay: '200 ₪', bonus: '50 ₪', gross: '2,660 ₪',
    });
  });

  test('סיכום חודשי ודוח PDF', async ({ boot }) => {
    const page = await boot({ shifts: MONTH() });
    await page.evaluate(() => showAppTab('summary')); await set(page, { monthFilter: '2026-12' });
    const amounts = (await page.evaluate(() => [...document.querySelectorAll('#summary .pr-amt')].map(x => x.textContent))).map(clean);
    expect(amounts).toContain('200 ₪'); // תוספות מיוחדות; היום מופיעות פעמיים (S10), ולכן לא נספרות כאן
    expect(amounts.filter(x => x !== '200 ₪')).toEqual(['902 ₪', '990 ₪', '231 ₪', '41 ₪', '0 ₪', '110 ₪', '48 ₪', '88 ₪', '50 ₪']);
    const pdf = await page.evaluate(() => { exportMonthlyPdf(); const d = new DOMParser().parseFromString(document.getElementById('pdfPreviewFrame').srcdoc, 'text/html'); return [...d.querySelectorAll('.box')].map(b => b.textContent); });
    expect(pdf.map(clean)).toEqual(expect.arrayContaining(['ברוטו מחושב2,660 ₪', 'תוספות מיוחדות200 ₪', 'תוספת לילה110 ₪', 'תוספות ידניות50 ₪', 'נטו משוער2,296 ₪']));
  });
});

test.describe('נטו', () => {
  // חישוב עצמאי של מדרגות המס והביטוח לשנת 2026, להשוואה מול האפליקציה
  const expectedNet = gross => {
    const bands = [[7010, 0.10], [10060, 0.14], [19000, 0.20], [25100, 0.31], [46690, 0.35], [60130, 0.47], [Infinity, 0.50]];
    let tax = 0, from = 0;
    for (const [to, rate] of bands) { tax += Math.max(0, Math.min(gross, to) - from) * rate; from = to; }
    // זיכוי של 35% על הפקדת העובד לפנסיה (סעיף 45א): 6.5% משכר הבסיס, עד 182 שעות
    const pensionCredit = Math.min(gross, 182 * BASE) * 0.065 * 0.35;
    const two = (lo, hi) => Math.min(gross, 7703) * lo + Math.max(0, Math.min(gross, 51910) - 7703) * hi;
    return { tax: Math.max(0, tax - 2.25 * 242 - pensionCredit), nationalInsurance: two(0.0104, 0.07), healthInsurance: two(0.0323, 0.0517) };
  };

  test('מס הכנסה, ביטוח לאומי וביטוח בריאות לפי המדרגות', async ({ boot }) => {
    const page = await boot();
    for (const g of [0, 5000, 7010, 7703, 10060, 12000, 15000, 20000, 30000, 55000, 70000]) {
      const n = await page.evaluate(x => estimateNetDetails(x), g);
      const e = expectedNet(g);
      for (const k of Object.keys(e)) expect.soft(money(n[k]), `${k} בברוטו ${g}`).toBe(money(e[k]));
    }
  });

  test('נטו = ברוטו פחות כל הניכויים', async ({ boot }) => {
    const page = await boot();
    for (const g of [8000, 12000, 20000]) {
      const n = await page.evaluate(x => estimateNetDetails(x), g);
      const sum = n.tax + n.nationalInsurance + n.healthInsurance + n.pension + n.studyFund + n.unionDeduction;
      expect(money(n.net), String(g)).toBe(money(g - sum));
    }
  });

  test('נקודות זיכוי ומדרגות שהוזנו ידנית נכנסות לחישוב', async ({ boot }) => {
    const page = await boot({ settings: { creditPoints: '3.25' } });
    const tax = await page.evaluate(() => estimateNetDetails(15000).tax);
    expect(money(tax)).toBe(money(701 + 3050 * 0.14 + 4940 * 0.2 - 3.25 * 242 - 182 * BASE * 0.065 * 0.35));
  });
});

test.describe('ימי היעדרות', () => {
  const plan = (page, ...a) => page.evaluate(x => buildLeaveDayPlan(...x).map(d => [d.date, d.pct]), a);

  test('רצף מחלה לפי חוק: 0, 50, 50, 100', async ({ boot }) => {
    const page = await boot();
    expect(await plan(page, 'sick', '2026-12-20', 5, '', false, null)).toEqual([
      ['2026-12-20', 0], ['2026-12-21', 50], ['2026-12-22', 50], ['2026-12-23', 100], ['2026-12-24', 100]]);
  });

  test('רצף מחלה ממשיך ימים שכבר נשמרו', async ({ boot }) => {
    const page = await boot({ shifts: [leave('sick', '2026-12-18', 0), leave('sick', '2026-12-19', 50)] });
    expect((await plan(page, 'sick', '2026-12-20', 2, '', false, null)).map(d => d[1])).toEqual([50, 100]);
  });

  test('אחוז ידני חל על כל הימים', async ({ boot }) => {
    const page = await boot();
    expect((await plan(page, 'vacation', '2026-12-20', 3, '60', true, null)).map(d => d[1])).toEqual([60, 60, 60]);
  });
});

test.describe('בדיקות חריגה', () => {
  const codes = (page, id) => page.evaluate(i => validateShiftCompliance(shifts.find(s => s.id === i), shifts, { includeNext: true }).map(v => v.code), id);

  test('מעל 12 שעות, מנוחה קצרה ופיצול קצר', async ({ boot }) => {
    const page = await boot({ shifts: [
      shift({ id: 'ok', date: '2026-12-01' }), shift({ id: 'long', date: '2026-12-06', start: '06:00', end: '18:30' }),
      shift({ id: 'late', date: '2026-12-08', start: '15:00', end: '23:30' }), shift({ id: 'early', date: '2026-12-09', start: '05:00', end: '12:00' }),
      shift({ id: 'split', date: '2026-12-13', dayType: 'split', start: '06:00', end: '10:00', splitEnd1: '10:00', splitStart2: '12:00', splitEnd2: '16:00' }),
    ] });
    expect(await codes(page, 'ok')).toEqual([]);
    expect(await codes(page, 'long')).toContain('over_12h');
    expect(await codes(page, 'late')).toContain('next_rest_under_8h');
    expect(await codes(page, 'early')).toContain('rest_under_8h');
    expect(await codes(page, 'split')).toContain('split_under_3h');
  });
});
