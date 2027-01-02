// משמרות כפולות (D3): נמחקת רק רשומה שכל המידע שלה נמצא ברשומה שנשארת.
const { test, expect, KEYS, storedShifts, set } = require('../helpers/app');
const { shift, leave, trip } = require('../helpers/data');
const { fakeNative } = require('../helpers/native');

const T = (o = {}) => trip({ id: 't1', startTime: '07:00', endTime: '08:00', rb: 'RB1', ...o });
const ids = list => list.map(s => s.id);
const dedupe = (page, list) => page.evaluate(l => dedupeShifts(l), list);
const reopened = async page => { await page.reload(); await page.waitForTimeout(300); return storedShifts(page); };
const backup = shifts => JSON.stringify({ app: 'salary-work-hours', backupVersion: 1, data: { shifts, settings: {}, payslips: {} } });
const restore = (page, shifts) => Promise.all([page.waitForEvent('load'), page.setInputFiles('#restoreFile', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(backup(shifts)) })]);

// אותו תאריך ואותן שעות, אבל בכל אחת מידע שאין בשנייה
const PAIRS = {
  'סיבובים שונים': [{ trips: [T()] }, { trips: [T({ id: 't2', startTime: '09:00', endTime: '10:00' })] }],
  'אותו סיבוב, קרון אחר': [{ trips: [T()] }, { trips: [T({ rb: 'RB2' })] }],
  'דיווחים שונים': [{ reports: [{ id: 'r1', type: 'אחר', description: 'א' }] }, { reports: [{ id: 'r2', type: 'אחר', description: 'ב' }] }],
  'סיבוב מול דיווח': [{ trips: [T()] }, { reports: [{ id: 'r', type: 'אחר', description: 'א' }] }],
  'אישורים שונים': [{ approvals: [{ id: 'p1', what: 'א' }] }, { approvals: [{ id: 'p2', what: 'ב' }] }],
  'מיקום מהסדרן': [{ customStartLocation: 'תחנה א' }, { customStartLocation: 'תחנה ב' }],
  'אירועי תוכנית שונים': [{ plannedEvents: [{ id: 'e1', type: 'הפסקה', plannedStart: '07:00' }] }, { plannedEvents: [{ id: 'e2', type: 'הפסקה', plannedStart: '08:00' }] }],
  'שדה שהאפליקציה לא מכירה': [{ future: { a: 1 } }, { future: { a: 2 } }],
  'תוספת במבנה הישן': [{ extraLoopType: undefined, extraLoop: true }, { trips: [T()] }],
};

test.describe('מידע שונה נשמר', () => {
  for (const [name, [a, b]] of Object.entries(PAIRS))
    test(`${name}: שתי המשמרות נשארות בטעינה, ברענון חוזר ובשחזור`, async ({ boot }) => {
      const list = [shift({ id: 'a', ...a }), shift({ id: 'b', ...b })].map(s => JSON.parse(JSON.stringify(s)));
      const page = await boot({ shifts: list });
      expect(await storedShifts(page)).toEqual(list);
      expect(await reopened(page)).toEqual(list);
      const other = await boot({ shifts: [] });
      await restore(other, list); await other.waitForTimeout(300);
      expect(await storedShifts(other)).toEqual(list);
      expect([...page.errors, ...other.errors]).toEqual([]);
    });

  test('כל שדה שנוסף לאחת הרשומות שורד, בכל סדר', async ({ boot }) => {
    const page = await boot({});
    const extras = { trips: [T()], reports: [{ id: 'r' }], approvals: [{ id: 'p' }], plannedEvents: [{ id: 'e', type: 'x' }], ddPlanSnapshot: { sourceStart: '05:00' }, customStartLocation: 'א', customEndLocation: 'ב', dispatcherLocationOverride: true, extraLoop: true, nightLine2: true, future: 7 };
    for (const [k, v] of Object.entries(extras)) for (const flip of [false, true]) {
      const list = [shift({ id: 'a' }), shift({ id: 'b', [k]: v })]; if (flip) list.reverse();
      const out = await dedupe(page, list);
      expect.soft(out.map(s => s[k]).filter(x => JSON.stringify(x) === JSON.stringify(v)), `${k} ${flip}`).toHaveLength(1);
      expect.soft(out, `${k} ${flip}`).toHaveLength(1); // לרשומה הריקה אין מידע משלה
    }
  });

  test('תו | בהערה לא הופך שתי משמרות שונות לזהות', async ({ boot }) => {
    const page = await boot({});
    const out = await dedupe(page, [shift({ id: 'a', breakMin: '0', notes: '0|x' }), shift({ id: 'b', breakMin: '0|0', notes: 'x' })]);
    expect(ids(out)).toEqual(['a', 'b']);
  });

  test('שינוי קבוצתי שהופך שתי משמרות מתועדות לזהות בשעות: שום תיעוד לא נעלם בשמירה או בפתיחה הבאה', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'a', trips: [T()] }), shift({ id: 'b', notes: 'אחר', reports: [{ id: 'r', type: 'אחר', description: 'תיעוד' }] })] });
    await page.evaluate(() => { shifts[1].notes = ''; finishBulkShiftMutation(['b']); applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]); });
    const after = await reopened(page);
    expect(after).toHaveLength(3);
    expect(after[0].trips).toHaveLength(1); expect(after[1].reports[0].description).toBe('תיעוד');
  });
});

test.describe('כפילות אמיתית עדיין נמחקת', () => {
  test('זהות לגמרי, או שונות רק במזהים ובמונים טכניים: נשארת הראשונה', async ({ boot }) => {
    const page = await boot({});
    const dd = (n, o = {}) => shift({ id: 's' + n, ddType: 'DD', ddNumber: '10', icsSeq: n, trips: [trip({ id: 't' + n, createdAt: 'c' + n, source: 'dd', plannedStart: '06:30' })], plannedEvents: [{ id: 'e' + n, type: 'הפסקה' }], ddPlanSnapshot: { number: '10', copiedAt: 'c' + n }, ...o });
    expect(ids(await dedupe(page, [shift({ id: 'a' }), shift({ id: 'b' }), shift({ id: 'c' })]))).toEqual(['a']);
    expect(await dedupe(page, [dd(1), dd(2)])).toEqual([dd(1)]);
    expect(ids(await dedupe(page, [leave('sick', '2026-12-16', 50, { id: 'x' }), leave('sick', '2026-12-16', 50, { id: 'y' })]))).toEqual(['x']);
    // רשומה ישנה בלי השדות החדשים מול אותה רשומה עם ערכי ברירת מחדל
    expect(ids(await dedupe(page, [{ id: 'old', date: '2026-12-15', start: '06:00', end: '15:00' }, shift({ id: 'new' })]))).toEqual(['old']);
  });

  test('אחת מתועדת והשנייה ריקה או רק מתוכננת: נשאר התיעוד, עם המזהה של הראשונה', async ({ boot }) => {
    const page = await boot({});
    const plan = id => trip({ id, source: 'dd', plannedStart: '06:30', plannedEnd: '07:38' });
    const done = { ...plan('t2'), startTime: '06:31', endTime: '07:40', rb: 'RB9', timingStatus: 'late', varianceMinutes: 2 };
    const reports = [{ id: 'r', type: 'אחר', description: 'x', tripId: 't2' }];
    const first = shift({ id: 'a', icsSeq: 3, icsExportedSeq: 3, trips: [plan('t1')] }), second = shift({ id: 'b', trips: [done], reports });
    for (const list of [[first, second], [second, first]]) {
      const [out, ...rest] = await dedupe(page, list);
      expect(rest).toEqual([]);
      expect(out.id).toBe(list[0].id); expect(out.icsExportedSeq).toBe(list[0].icsExportedSeq);
      expect(out.trips).toEqual([done]); expect(out.reports).toEqual(reports); // הקישור בין הדיווח לסיבוב נשמר
    }
  });

  test('שלוש רשומות: שתיים עם מידע שונה נשארות, והריקה נמחקת בכל סדר; הפעלה חוזרת לא משנה דבר', async ({ boot }) => {
    const page = await boot({});
    const A = shift({ id: 'a', trips: [T()] }), B = shift({ id: 'b', reports: [{ id: 'r' }] }), C = shift({ id: 'c' });
    for (const list of [[A, B, C], [A, C, B], [B, A, C], [B, C, A], [C, A, B], [C, B, A]]) {
      const out = await dedupe(page, list);
      expect(out).toHaveLength(2);
      expect(out.flatMap(s => s.trips)).toHaveLength(1); expect(out.flatMap(s => s.reports)).toHaveLength(1);
      expect(await dedupe(page, out)).toEqual(out);
    }
  });

  test('רשומה שלישית שמכילה את כל המידע של שתי קודמות מחליפה את שתיהן', async ({ boot }) => {
    const page = await boot({});
    const out = await dedupe(page, [shift({ id: 'a', trips: [T()] }), shift({ id: 'b', reports: [{ id: 'r' }] }), shift({ id: 'c', trips: [T()], reports: [{ id: 'r' }] })]);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ id: 'a', trips: [T()], reports: [{ id: 'r' }] });
  });

  test('כפילות שמורה מלפני העדכון מתנקה פעם אחת בטעינה, והשכר נספר פעם אחת', async ({ boot }) => {
    const one = await boot({ shifts: [shift({ id: 'a', trips: [T()] })], settings: { baseRate: '60' } });
    const two = await boot({ shifts: [shift({ id: 'a' }), shift({ id: 'b', trips: [T()] })], settings: { baseRate: '60' } });
    expect(await storedShifts(two)).toHaveLength(1);
    const pay = p => p.evaluate(() => shifts.reduce((n, s) => n + calcShift(s).pay, 0));
    expect(await pay(two)).toBe(await pay(one));
  });

  test('הוספה ידנית זהה, הזנה חודשית וייבוא סדרן חוזרים לא מכפילים ולא מוחקים תיעוד', async ({ boot }) => {
    const doc = shift({ id: 'a', dayType: 'regular', trips: [T()], reports: [{ id: 'r' }] });
    const page = await boot({ shifts: [doc] });
    await page.evaluate(() => { applyDispatcherShifts([{ date: '2026-12-15', start: '06:00', end: '15:00', dayType: 'regular' }]); });
    expect(await storedShifts(page)).toEqual([doc]);
    await page.evaluate(() => { openShiftModal(); });
    await set(page, { date: '2026-12-15', dayType: 'regular', start: '06:00', end: '15:00', breakMin: '0', notes: '' });
    await page.evaluate(() => document.getElementById('addShift').onclick());
    expect(page.dialogs.at(-1).message).toContain('כבר קיימת');
    expect(await storedShifts(page)).toEqual([doc]);
  });
});

test('ייבוא סדרן עם מיקום למשמרת קיימת זהה: המיקום נוסף, והמזהה הקיים נשמר', async ({ boot }) => {
  const page = await boot({ shifts: [shift({ id: 'a', dayType: 'regular' })] });
  await page.evaluate(() => { applyDispatcherShifts([{ date: '2026-12-15', start: '06:00', end: '15:00', dayType: 'regular', startLocation: 'תחנה א' }]); });
  const list = await storedShifts(page);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ id: 'a', customStartLocation: 'תחנה א' });
});

test('נתונים פגומים (D1) ושחזור שנקטע (D5): הניקוי לא כותב עליהם', async ({ boot }) => {
  const broken = JSON.stringify([shift({ id: 'a' }), shift({ id: 'b' })]).slice(0, -3);
  const page = await boot({ ls: { [KEYS.shifts]: broken } });
  expect(await page.evaluate(k => localStorage.getItem(k), KEYS.shifts)).toBe(broken);
  const twins = JSON.stringify([shift({ id: 'a' }), shift({ id: 'b' })]);
  const J = 'salaryApp.restoreJournal.v1';
  const busy = await boot({ ls: { [KEYS.shifts]: twins, [J]: { at: Date.parse('2026-12-16T10:00:00+02:00'), before: { [KEYS.settings]: null } } } });
  expect(await busy.evaluate(k => localStorage.getItem(k), KEYS.shifts)).toBe(twins);
});

test('אנדרואיד: הווידג׳ט והתזכורות מקבלים את שתי המשמרות השונות', async ({ boot }) => {
  const page = await boot({ shifts: [shift({ id: 'a', date: '2026-12-17', trips: [T()] }), shift({ id: 'b', date: '2026-12-17', reports: [{ id: 'r' }] })], init: [fakeNative()] });
  await page.evaluate(() => window.SalaryNativeBridge.syncAll(true));
  expect(ids(await page.evaluate(() => shifts))).toEqual(['a', 'b']);
  expect(await page.evaluate(() => window.__native.count('syncLiveState'))).toBeGreaterThan(0);
  expect(page.errors).toEqual([]);
});
