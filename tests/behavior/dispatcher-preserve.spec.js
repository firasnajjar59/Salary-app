// T-11: ייבוא הודעת סדרן לא מוחק מידע ממשמרת קיימת, ולא מעדכן כשההתאמה לא חד-משמעית.
const { test, expect, storedShifts } = require('../helpers/app');
const { shift, leave, trip, DD_TABLES } = require('../helpers/data');

const D = '2026-12-17';
const msg = (s, e, day = 'יום חמישי') => `${day} התייצבות דיפו ${s} סיום הדסה ${e}`;
const settings = { baseRate: '60', travelPerDay: '16' };
const open = (page, ...m) => page.evaluate(t => DispatcherImport.openModal(t), m.join('\n'));
const confirm = page => page.evaluate(() => { const b = document.getElementById('confirmDispatcherImportBtn'); if (!b.disabled) b.click(); return !b.disabled; });
const field = (f, i = 0) => `#dispatcherParsedList [data-disp-field="${f}"][data-idx="${i}"]`;
const cards = async page => { const out = []; for (let i = 0; i < await page.locator('.disp-shift-card').count(); i++) { const sel = page.locator(field('action', i)); out.push([await page.locator(field('selected', i)).isChecked(), await sel.count() ? await sel.inputValue() : 'new']); } return out; };
const desc = (page, i = 0) => page.locator(`[data-disp-desc="${i}"]`);
const full = (o = {}) => shift({
  id: 'x', date: D, ddType: 'DD', ddNumber: '10', line: 'red', notes: 'הערה ידנית', bonus: '25', breakMin: '20', extraLoopType: 'full', nightLineType: 'to2', dayType: 'auto', customField: { future: 1 },
  ddPlanSnapshot: { number: '10', copiedAt: 'z' }, plannedEvents: [{ id: 'p', type: 'הפסקה' }], trips: [trip({ id: 't', startTime: '07:00', endTime: '08:03', rb: 'RB9' })],
  reports: [{ id: 'r', type: 'אחר', description: 'd', eventTime: '08:00', tripId: 't' }], approvals: [{ id: 'ap', type: 'x' }], ...o });

test('עדכון משנה רק שעות, מיקומים והערות; כל שדה אחר נשאר בדיוק כפי שהיה', async ({ boot }) => {
  const page = await boot({ shifts: [full()], settings });
  const before = (await page.evaluate(() => structuredClone(shifts)))[0];
  await open(page, msg('06:00', '14:30') + ', סידור מיוחד');
  expect(await cards(page)).toEqual([[true, 'update:x']]);
  await confirm(page);
  const after = (await storedShifts(page))[0];
  const changed = Object.keys({ ...before, ...after }).filter(k => JSON.stringify(before[k]) !== JSON.stringify(after[k])).sort();
  expect(changed).toEqual(['customEndLocation', 'customStartLocation', 'dispatcherLocationOverride', 'end', 'icsSeq', 'notes']);
  expect(after).toMatchObject({ end: '14:30', notes: 'הערה ידנית | התייצבות: דיפו | סיום: הדסה | סידור מיוחד', customStartLocation: 'דיפו', customEndLocation: 'הדסה' });
  await open(page, msg('06:00', '14:30') + ', סידור מיוחד'); await confirm(page);
  expect((await storedShifts(page))[0].notes).toBe(after.notes); // ייבוא חוזר לא מכפיל הערות
});

test('הודעה בלי מיקום, או מחיקת ההערה בכרטיס, לא מוחקות מיקום והערות קיימים', async ({ boot }) => {
  const page = await boot({ shifts: [full({ customStartLocation: 'גילו', customEndLocation: 'מלחה', dispatcherLocationOverride: true })] });
  await open(page, 'יום חמישי 06:00 - 14:00'); await page.fill(field('notes'), ''); await confirm(page);
  expect((await storedShifts(page))[0]).toMatchObject({ end: '14:00', notes: 'הערה ידנית', customStartLocation: 'גילו', customEndLocation: 'מלחה', dispatcherLocationOverride: true });
  await open(page, 'יום חמישי התייצבות דיפו 06:00 סיום 14:00'); await confirm(page);
  expect((await storedShifts(page))[0]).toMatchObject({ customStartLocation: 'דיפו', customEndLocation: 'מלחה' });
});

test('מיקום ישן שכבר לא בתוקף לא חוזר לתצוגה כשההודעה כוללת רק צד אחד', async ({ boot }) => {
  const page = await boot({ shifts: [full({ customStartLocation: 'ישן', customEndLocation: 'ישן', dispatcherLocationOverride: false })] });
  await open(page, 'יום חמישי 06:00 - 14:30'); await confirm(page);
  expect((await storedShifts(page))[0]).toMatchObject({ customStartLocation: 'ישן', dispatcherLocationOverride: false });
  await open(page, 'יום חמישי התייצבות דיפו 06:00 סיום 14:00'); await confirm(page);
  expect(await page.evaluate(() => shiftRouteEndpoints(shifts[0]))).toEqual({ start: 'דיפו', end: 'תחנה ב' });
});

test('סוג היום שנקבע ידנית נשמר ומוצג, והשכר נשאר; הוא משתנה רק כשהמשתמש בוחר', async ({ boot }) => {
  for (const [dayType, shown] of [['holiday', 'holiday'], ['auto', 'regular'], ['saturday', 'saturday']]) {
    const page = await boot({ shifts: [full({ dayType })], settings });
    const pay = () => page.evaluate(() => calcShift(shifts[0]).pay), before = await pay();
    await open(page, msg('06:00', '15:00'));
    await expect(page.locator(field('dayType'))).toHaveValue(shown);
    await confirm(page);
    expect((await storedShifts(page))[0].dayType).toBe(dayType); expect(await pay()).toBe(before);
    await open(page, msg('06:00', '15:00')); await page.selectOption(field('dayType'), 'friday'); await confirm(page);
    expect((await storedShifts(page))[0].dayType).toBe('friday');
  }
});

const split = (o = {}) => full({ dayType: 'split', start: '06:00', end: '18:00', splitEnd1: '10:00', splitStart2: '14:00', splitEnd2: '18:00', ...o });
test.describe('פיצול', () => {
  test('אותן שעות כלליות: הפיצול והשכר נשמרים', async ({ boot }) => {
    const page = await boot({ shifts: [split()], settings });
    const pay = await page.evaluate(() => calcShift(shifts[0]).pay);
    await open(page, msg('06:00', '18:00')); expect(await cards(page)).toEqual([[true, 'update:x']]); await confirm(page);
    expect((await storedShifts(page))[0]).toMatchObject({ dayType: 'split', splitEnd1: '10:00', splitStart2: '14:00', splitEnd2: '18:00', ddNumber: '10' });
    expect(await page.evaluate(() => calcShift(shifts[0]).pay)).toBe(pay);
  });
  test('שעות אחרות, או שתי שורות לשני החלקים: שום דבר לא נכתב בלי החלטה', async ({ boot }) => {
    for (const [s, m] of [[split(), [msg('06:00', '17:00')]], [split(), [msg('06:00', '10:00'), msg('14:00', '18:00')]], [split({ end: '10:00', splitStart2: '', splitEnd2: '', splitDidNotReturn: true }), [msg('06:00', '18:00')]]]) {
      const page = await boot({ shifts: [s] }), before = JSON.stringify(await storedShifts(page));
      await open(page, ...m);
      expect(await cards(page)).toEqual(m.map(() => [false, '']));
      expect(await confirm(page)).toBe(false); expect(JSON.stringify(await storedShifts(page))).toBe(before);
    }
  });
  test('בחירה מפורשת בעדכון: השעות מההודעה נכנסות, ושעות הפיצול נשארות שמורות ברשומה', async ({ boot }) => {
    const page = await boot({ shifts: [split()], settings });
    await open(page, msg('06:00', '14:00')); await page.selectOption(field('action'), 'update:x'); await confirm(page);
    expect((await storedShifts(page))[0]).toMatchObject({ dayType: 'regular', start: '06:00', end: '14:00', splitEnd1: '10:00', splitStart2: '14:00', splitEnd2: '18:00' });
    expect(await page.evaluate(() => { const plain = { ...shifts[0], splitEnd1: '', splitStart2: '', splitEnd2: '' }; return calcShift(shifts[0]).pay === calcShift(plain).pay; })).toBe(true);
  });
  test('DD מפוצל בלי שעות בפועל: השעות מתעדכנות והוא נשאר פיצול', async ({ boot }) => {
    const page = await boot({ shifts: [split({ splitEnd1: '', splitStart2: '', splitEnd2: '' })] });
    await open(page, msg('06:00', '19:00')); await confirm(page);
    expect((await storedShifts(page))[0]).toMatchObject({ dayType: 'split', end: '19:00' });
  });
});

test('מחלה או חופשה לא מוחלפת במשמרת עבודה בלי בחירה מפורשת', async ({ boot }) => {
  for (const type of ['sick', 'vacation']) {
    const page = await boot({ shifts: [leave(type, D, 50, { id: 'x', notes: 'אישור', start: '06:00', end: '14:00' })] }), before = await storedShifts(page);
    await open(page, msg('06:00', '14:00'));
    expect(await cards(page)).toEqual([[false, '']]); expect(await confirm(page)).toBe(false); expect(await storedShifts(page)).toEqual(before);
    await page.selectOption(field('action'), 'update:x'); await confirm(page);
    expect((await storedShifts(page))[0]).toMatchObject({ dayType: 'regular', leavePayPct: null, notes: 'אישור | התייצבות: דיפו | סיום: הדסה' });
  }
});

test.describe('כמה משמרות באותו תאריך', () => {
  const a = full({ id: 'a', start: '05:00', end: '09:00' }), b = full({ id: 'b', start: '15:00', end: '20:00', notes: 'ערב' });
  const CASES = {
    'שעות זהות לאחת מהן': [[a, b], [msg('15:00', '20:00')], [[true, 'update:b']]],
    'שעות שלא מתאימות לאף אחת': [[a, b], [msg('06:00', '14:00')], [[false, '']]],
    'שתי רשומות עם אותן שעות (כפילות שנשמרה אחרי D3)': [[a, full({ id: 'c', start: '05:00', end: '09:00', notes: 'אחר' })], [msg('05:00', '09:00')], [[false, '']]],
    'שתיים בהודעה, שתיהן זהות לקיימות': [[a, b], [msg('15:00', '20:00'), msg('05:00', '09:00')], [[true, 'update:b'], [true, 'update:a']]],
    'אחת זהה והשנייה היא היחידה שנותרה': [[a, b], [msg('05:00', '09:00'), msg('15:00', '21:00')], [[true, 'update:a'], [true, 'update:b']]],
    'שתיים בהודעה, קיימת אחת זהה: השנייה חדשה': [[a], [msg('05:00', '09:00'), msg('15:00', '20:00')], [[true, 'update:a'], [true, 'add']]],
    'שתיים בהודעה, קיימת אחת שונה': [[a], [msg('06:00', '10:00'), msg('15:00', '20:00')], [[false, ''], [false, '']]],
    'השנייה חופפת למשמרת שכבר הותאמה': [[a], [msg('05:00', '09:00'), msg('08:00', '12:00')], [[true, 'update:a'], [false, '']]],
    'אותה שורה פעמיים בהודעה': [[a], [msg('05:00', '09:00'), msg('05:00', '09:00')], [[false, ''], [false, '']]],
    'הודעה בלי יום: התאריך מנוחש': [[full({ id: 'a', date: '2026-12-16', start: '05:00', end: '09:00' })], ['התייצבות דיפו 06:00 סיום הדסה 14:00'], [[false, '']]],
  };
  for (const [name, [list, m, expected]] of Object.entries(CASES)) test(name, async ({ boot }) => {
    const page = await boot({ shifts: list }), before = await storedShifts(page);
    await open(page, ...m);
    expect(await cards(page)).toEqual(expected);
    await confirm(page);
    const after = await storedShifts(page);
    for (const old of before) expect(after.find(s => s.id === old.id)).toMatchObject({ ddType: 'DD', ddNumber: '10', ddPlanSnapshot: old.ddPlanSnapshot, trips: old.trips, reports: old.reports, approvals: old.approvals });
    if (!expected[0][0]) expect(after).toEqual(before);
  });

  test('הבחירה של המשתמש קובעת ונשמרת גם אחרי שינוי שעות; אי אפשר לסמן בלי לבחור', async ({ boot }) => {
    const page = await boot({ shifts: [a, b] });
    await open(page, msg('06:00', '14:00'));
    await page.selectOption(field('action'), 'update:b');
    await page.fill(field('end'), '09:00'); await page.fill(field('start'), '05:00'); await page.locator(field('start')).dispatchEvent('change');
    expect(await cards(page)).toEqual([[true, 'update:b']]);
    await open(page, msg('06:00', '14:00')); await expect(page.locator(field('selected'))).toBeDisabled(); await page.selectOption(field('action'), 'add');
    await page.fill(field('start'), '05:00'); await page.fill(field('end'), '09:00'); await page.locator(field('end')).dispatchEvent('change');
    expect(await cards(page)).toEqual([[true, 'add']]); // האישור ל"הוסף" לא הופך לעדכון
    await page.fill(field('end'), '14:00'); await confirm(page);
    const after = await storedShifts(page);
    expect(after).toHaveLength(3); expect(after.find(s => s.id === 'a')).toMatchObject({ start: '05:00', end: '09:00' });
  });

  test('שתי משמרות מההודעה לאותה רשומה: הבחירה האחרונה קובעת, והשנייה דורשת בחירה מפורשת', async ({ boot }) => {
    const page = await boot({ shifts: [a] });
    await open(page, msg('06:00', '10:00'), msg('15:00', '20:00'));
    await page.selectOption(field('action', 0), 'update:a'); expect(await cards(page)).toEqual([[true, 'update:a'], [false, '']]);
    await expect(desc(page, 1)).toContainText('כבר נבחרה לעדכון ממשמרת אחרת');
    await page.selectOption(field('action', 1), 'update:a');
    expect(await cards(page)).toEqual([[false, ''], [true, 'update:a']]);
    await confirm(page);
    expect((await storedShifts(page)).map(s => [s.start, s.end, s.ddNumber])).toEqual([['15:00', '20:00', '10']]);
    expect(page.dialogs.at(-1).message).toBe('הייבוא הסתיים: נוספו 0 · עודכנו 1 · לא נשמרו 1.');
    // אחרי בחירה מפורשת ב"הוסף" נשמרות שתיהן
    await open(page, msg('06:00', '10:00'), msg('15:00', '21:00'));
    await page.selectOption(field('action', 1), 'update:a'); await page.selectOption(field('action', 0), 'add'); await confirm(page);
    expect((await storedShifts(page)).map(s => [s.start, s.end, s.ddNumber]).sort()).toEqual([['06:00', '10:00', ''], ['15:00', '21:00', '10']]);
  });

  test('שינוי תאריך בכרטיס מחשב התאמה מחדש', async ({ boot }) => {
    const page = await boot({ shifts: [a, full({ id: 'z', date: '2026-12-20', start: '06:00', end: '15:00' })] });
    await open(page, msg('05:00', '10:00')); expect(await cards(page)).toEqual([[true, 'update:a']]);
    await page.fill(field('date'), '2026-12-20'); await page.locator(field('date')).dispatchEvent('change');
    expect(await cards(page)).toEqual([[true, 'update:z']]);
    await page.fill(field('date'), '2026-12-21'); await page.locator(field('date')).dispatchEvent('change');
    expect(await cards(page)).toEqual([[true, 'new']]);
  });
});

test('נתונים ישנים בלי השדות החדשים מתעדכנים בלי שגיאה', async ({ boot }) => {
  const page = await boot({ shifts: [{ id: 'old', date: D, start: '06:00', end: '15:00', notes: 'ישן' }], ddTables: DD_TABLES });
  await open(page, msg('06:00', '14:00')); await confirm(page);
  expect((await storedShifts(page))[0]).toMatchObject({ id: 'old', end: '14:00', notes: 'ישן | התייצבות: דיפו | סיום: הדסה', icsSeq: 1 });
  expect(page.errors).toEqual([]);
});
