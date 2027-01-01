// טבלת ייחוס רחבה: מאות צירופים של יום, שעות, הפסקה, פיצול ותוספות, עם התוצאה המלאה של מנוע השכר היום.
// תפקידה לתפוס כל שינוי, גם באגורה אחת, במהלך ארגון מחדש של הקוד.
// עדכון מכוון, רק אחרי אישור לשינוי בחישוב: npm run golden:update
const fs = require('fs');
const path = require('path');
const { test, expect, money } = require('../helpers/app');

const FILE = path.join(__dirname, '..', 'fixtures', 'payroll-golden.json');
const DATES = { חול: '2026-12-15', שישי: '2026-12-18', שבת: '2026-12-19' };
const TIMES = [['06:00', '15:00'], ['04:33', '14:01'], ['14:00', '22:30'], ['22:00', '06:00'], ['17:15', '03:40'], ['23:30', '07:15'], ['06:00', '20:00'], ['10:00', '10:00'], ['12:00', '12:20']];
const EXTRAS = [{}, { breakMin: '45' }, { extraLoopType: 'half', bonus: '33.5' }, { extraLoopType: 'full', nightLineType: 'to2' }, { nightLineType: 'over3', breakMin: '20' }];
const SPLITS = [
  { splitEnd1: '10:00', splitStart2: '14:00', splitEnd2: '19:00' }, { splitEnd1: '10:00', splitStart2: '12:00', splitEnd2: '18:00' },
  { splitEnd1: '10:00', splitStart2: '20:00', splitEnd2: '01:00' }, { splitEnd1: '10:00', splitDidNotReturn: true }, {},
];
const SETTINGS = { רגיל: {}, מותאם: { baseRate: '61.3', nightPct: '27', holidayPct: '175', regularDailyHours: '8', ot125Hours: '1.5', nightStart: '21:30', nightEnd: '05:30', travelPerDay: '22.6', perDiemPerDay: '31' } };

function cases() {
  const out = [];
  for (const [d, date] of Object.entries(DATES)) {
    for (const [start, end] of TIMES) for (const dayType of d === 'חול' ? ['auto', 'holiday', 'friday', 'saturday'] : ['auto', 'regular', 'holiday'])
      for (const e of EXTRAS) out.push([`${d} ${start}-${end} ${dayType} ${JSON.stringify(e)}`, { date, start, end, dayType, breakMin: '0', ...e }]);
    for (const s of SPLITS) for (const e of EXTRAS) out.push([`${d} פיצול ${JSON.stringify({ ...s, ...e })}`, { date, start: '06:00', end: '19:00', dayType: 'split', breakMin: '0', ...s, ...e }]);
  }
  for (const t of ['sick', 'vacation']) for (const pct of [null, 0, 37.5, 50, 100]) for (const bonus of ['0', '120'])
    out.push([`${t} ${pct} ${bonus}`, { date: DATES.חול, start: '', end: '', dayType: t, leavePayPct: pct, bonus }]);
  return out;
}
const PARTS = ['regMin', 'ot1Min', 'ot2Min', 'nightMin', 'regPay', 'ot1Pay', 'ot2Pay', 'nightExtra', 'travel', 'perDiem', 'bonus', 'specialPay', 'pay'];

test('כל הצירופים זהים לטבלת הייחוס', async ({ boot }) => {
  const actual = {};
  for (const [name, settings] of Object.entries(SETTINGS)) {
    const page = await boot({ settings });
    const rows = await page.evaluate(({ list, parts }) => list.map(([n, s]) => { const c = calcShift({ id: 'g', ...s }); return [n, parts.map(p => c[p])]; }), { list: cases(), parts: PARTS });
    for (const [n, v] of rows) actual[`${name} | ${n}`] = v.map(money).join(' ');
    const net = await page.evaluate(() => [0, 3000, 7010, 7703, 9000, 10060, 14321.5, 19000, 25100, 46690, 51910, 60130, 90000].map(g => {
      const n = estimateNetDetails(g); return [g, [n.tax, n.nationalInsurance, n.healthInsurance, n.pension, n.studyFund, n.unionDeduction, n.net]];
    }));
    for (const [g, v] of net) actual[`${name} | נטו ${g}`] = v.map(money).join(' ');
  }
  if (process.env.UPDATE_GOLDEN) fs.writeFileSync(FILE, JSON.stringify(actual, null, 1) + '\n');
  const golden = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  expect(Object.keys(actual).length).toBe(Object.keys(golden).length);
  const changed = Object.keys(golden).filter(k => golden[k] !== actual[k]).map(k => `${k}\n  היה:   ${golden[k]}\n  עכשיו: ${actual[k]}`);
  expect(changed.slice(0, 20), `${changed.length} צירופים השתנו. סדר העמודות: ${PARTS.join(' ')}`).toEqual([]);
});
