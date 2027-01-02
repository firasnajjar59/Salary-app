// T-11: מה שמוצג לפני אישור ייבוא סדרן, חלון האישור, והסיכום בסוף.
const { test, expect, storedShifts } = require('../helpers/app');
const { shift, leave, trip, DD_TABLES } = require('../helpers/data');

const D = '2026-12-17', settings = { baseRate: '60', travelPerDay: '16' };
const msg = (s, e, day = 'יום חמישי') => `${day} התייצבות דיפו ${s} סיום הדסה ${e}`;
const open = (page, ...m) => page.evaluate(t => DispatcherImport.openModal(t), m.join('\n'));
const save = page => page.evaluate(() => document.getElementById('confirmDispatcherImportBtn').click());
const field = (f, i = 0) => `#dispatcherParsedList [data-disp-field="${f}"][data-idx="${i}"]`;
const desc = (page, i = 0) => page.locator(`[data-disp-desc="${i}"]`);
const raw = page => page.evaluate(() => [localStorage.getItem('salaryApp.shifts.v1'), JSON.stringify(shifts)]);
const split = (o = {}) => shift({ id: 'x', date: D, dayType: 'split', start: '06:00', end: '18:00', splitEnd1: '10:00', splitStart2: '14:00', splitEnd2: '18:00', ...o });
const answer = (page, ok) => page.evaluate(v => { window.__asked = []; window.confirm = m => { window.__asked.push(m.replace(/[\u200e\u200f\u00a0]/g, '').replace(/ +/g, ' ')); return v; }; }, ok);
const asked = page => page.evaluate(() => window.__asked);

test('מה ישתנה ומה יישמר: הערך הישן והחדש, וכל מה שנשאר', async ({ boot }) => {
  const page = await boot({ settings, shifts: [shift({ id: 'x', date: D, dayType: 'holiday', notes: 'ישן', bonus: '10', breakMin: '20', ddType: 'DD', ddNumber: '10', trips: [trip(), trip()], reports: [{ id: 'r' }], approvals: [{ id: 'p' }], customStartLocation: 'גילו', dispatcherLocationOverride: true })] });
  await open(page, msg('05:30', '14:30'));
  const text = await desc(page).innerText();
  for (const t of ['שעת התחלה: מ-06:00 ל-05:30', 'שעת סיום: מ-15:00 ל-14:30', 'מיקום התחלה: מ-גילו ל-דיפו', 'מיקום סיום: הדסה', 'להערות יתווסף: התייצבות: דיפו | סיום: הדסה', 'DD10', '2 סיבובים', 'דיווח אחד', 'אישור אחד', 'ההערות הקיימות', 'סוג יום: חג', 'תוספות', 'הפסקה']) expect.soft(text).toContain(t);
  expect(text).not.toContain('סוג יום: מ-');
  await page.fill(field('end'), '14:00'); // מתעדכן תוך כדי הקלדה
  await expect(desc(page)).toContainText('שעת סיום: מ-15:00 ל-14:00');
  await page.locator(field('notes')).focus(); await page.keyboard.type('Z9'); // לפני יציאה מהשדה
  await expect(desc(page)).toContainText('Z9');
  await page.fill(field('end'), ''); await expect(desc(page)).toContainText('יש להשלים שעות');
});

test('התצוגה לא משנה נתונים, וייבוא חוזר מציג שאין שינוי', async ({ boot }) => {
  const page = await boot({ settings, shifts: [shift({ id: 'x', date: D })] }), before = await raw(page);
  await open(page, msg('06:00', '14:00')); await page.fill(field('notes'), 'x');
  expect(await raw(page)).toEqual(before);
  // ההערה שהוקלדה בהודעה הקודמת לא עוברת להודעה החדשה
  await open(page, msg('06:00', '14:00')); await expect(desc(page)).toContainText('התייצבות: דיפו | סיום: הדסה'); await save(page); await open(page, msg('06:00', '14:00'));
  await expect(desc(page)).toContainText('שום דבר. המשמרת כבר מעודכנת');
});

test.describe('הפיכה למשמרת רגילה', () => {
  const CASES = {
    'פיצול': [split({ notes: 'n' }), ['מ-פיצול 06:00–10:00 / 14:00–18:00 ל-06:00–14:00', 'שעות הפיצול (06:00–10:00 / 14:00–18:00) יפסיקו להיספר', 'תוספת שעת הפיצול (1:00)', 'יישמר: ההערות הקיימות']],
    'פיצול שלא חזרו ממנו': [split({ end: '10:00', splitStart2: '', splitEnd2: '', splitDidNotReturn: true }), ['06:00–10:00 (לא חזר)']],
    'מחלה': [leave('sick', D, 50, { id: 'x' }), ['מ-יום מחלה 50% ל-06:00–14:00', 'אחוז התשלום שלו (50%) יימחקו', 'לא ייספר יותר כיום מחלה']],
    'חופשה': [leave('vacation', D, 100, { id: 'x' }), ['מ-יום חופש 100% ל-06:00–14:00', 'לא ייספר יותר כיום חופש']],
  };
  for (const [name, [sh, texts]] of Object.entries(CASES)) test(`${name}: מוצג מה יאבד וההשפעה על השכר; ביטול לא משנה דבר, אישור שומר`, async ({ boot }) => {
    const other = shift({ id: 'o', date: '2026-12-20' });
    const page = await boot({ settings, shifts: [sh, other] }), before = await raw(page);
    const payBefore = await page.evaluate(() => Math.round(calcShift({ ...shifts.find(s => s.id === 'x') }).pay));
    await open(page, msg('06:00', '14:00'), msg('06:00', '13:00', '20.12'));
    await expect(desc(page)).not.toContainText('יהפוך למשמרת רגילה');
    await page.selectOption(field('action'), 'update:x');
    await expect(desc(page)).toContainText('יהפוך למשמרת רגילה'); await expect(desc(page)).toContainText('השכר המחושב למשמרת');

    await answer(page, false); await save(page);
    expect(await raw(page)).toEqual(before); // גם העדכון הרגיל שבאותה הודעה לא נשמר
    expect(await asked(page)).toHaveLength(1);
    for (const t of texts) expect.soft((await asked(page))[0]).toContain(t);
    await expect(page.locator('#dispatcherImportModal')).toBeVisible(); expect(page.dialogs).toEqual([]);
    await expect(page.locator(field('action'))).toHaveValue('update:x');

    await answer(page, true); await save(page);
    const after = await storedShifts(page), x = after.find(s => s.id === 'x');
    expect(x).toMatchObject({ dayType: 'regular', start: '06:00', end: '14:00' }); expect(after.find(s => s.id === 'o').end).toBe('13:00');
    const payAfter = await page.evaluate(() => Math.round(calcShift({ ...shifts.find(s => s.id === 'x') }).pay));
    const [, from, to] = /למשמרת: מ-([\d,]+) ?₪ ל-([\d,]+) ?₪/.exec((await asked(page))[0]);
    expect([Number(from.replace(',', '')), Number(to.replace(',', ''))]).toEqual([payBefore, payAfter]);
  });

  test('בלי תעריף: אזהרה בלי סכום', async ({ boot }) => {
    const page = await boot({ settings: { baseRate: '0' }, shifts: [split()] });
    await open(page, msg('06:00', '14:00')); await page.selectOption(field('action'), 'update:x');
    await expect(desc(page)).toContainText('עשוי להשתנות. לא הוגדר תעריף'); await expect(desc(page)).not.toContainText('₪');
  });

  test('פיצול עם אותן שעות: השדה מציג שהוא נשאר פיצול ואין אישור; שינוי סוג היום ידנית דורש אישור', async ({ boot }) => {
    const page = await boot({ settings, shifts: [split()] }), before = await raw(page);
    await answer(page, false); await open(page, msg('06:00', '18:00'));
    await expect(page.locator(field('dayType')).locator('option:checked')).toHaveText('פיצול (ללא שינוי)');
    await expect(desc(page)).toContainText('פיצול 06:00–10:00 / 14:00–18:00');
    await page.selectOption(field('dayType'), 'regular'); await expect(desc(page)).toContainText('יהפוך למשמרת רגילה');
    await save(page); expect(await asked(page)).toHaveLength(1); expect(await raw(page)).toEqual(before);
    await open(page, msg('06:00', '18:00')); await save(page);
    expect(await asked(page)).toHaveLength(1); expect((await storedShifts(page))[0]).toMatchObject({ dayType: 'split', splitEnd1: '10:00', icsSeq: 1 });
  });

  test('עדכון רגיל והוספה ליד מחלה לא מבקשים אישור', async ({ boot }) => {
    const page = await boot({ settings, shifts: [shift({ id: 'x', date: D }), leave('sick', '2026-12-20', 50, { id: 's' })] });
    await answer(page, false); await open(page, msg('06:00', '14:00'), msg('06:00', '14:00', '20.12'));
    await page.selectOption(field('action', 1), 'add'); await save(page);
    expect(await asked(page)).toEqual([]); expect(await storedShifts(page)).toHaveLength(3);
    expect((await storedShifts(page)).find(s => s.id === 's')).toMatchObject({ dayType: 'sick', leavePayPct: 50 });
  });
});

test.describe('אזהרות לפני האישור', () => {
  const dd = (o = {}) => shift({ id: 'x', date: '2026-12-20', end: '14:00', ddType: 'DD', ddNumber: '10', ...o });
  const SUN = (s, e) => msg(s, e, '20.12');
  test('שעות שלא תואמות לתוכנית ה-DD: אזהרה, וה-DD לא משתנה', async ({ boot }) => {
    for (const snap of [{ sourceStart: '06:00', sourceEnd: '14:00' }, undefined]) { // תוכנית שמורה, ובלעדיה הטבלה הנוכחית
      const page = await boot({ settings, ddTables: DD_TABLES, shifts: [dd({ ddPlanSnapshot: snap })] });
      await open(page, SUN('06:00', '14:00')); await expect(desc(page)).not.toContainText('לא תואמות');
      await open(page, SUN('06:00', '16:00'));
      await expect(desc(page)).toContainText('שעות ההודעה (06:00–16:00) לא תואמות לתוכנית DD10 (06:00–14:00). ה-DD יישאר כפי שהוא');
      await expect(desc(page)).not.toContainText('שעות בפועל');
      await save(page);
      expect((await storedShifts(page))[0]).toMatchObject({ ddType: 'DD', ddNumber: '10', end: '16:00' });
    }
  });
  test('DD שמסתיים אחרי חצות מושווה לפי השעון', async ({ boot }) => {
    const page = await boot({ settings, shifts: [dd({ start: '22:00', end: '06:30', ddNumber: '12', ddPlanSnapshot: { sourceStart: '22:00', sourceEnd: '30:30' } })] });
    await open(page, SUN('22:00', '30:30')); await expect(desc(page)).not.toContainText('לא תואמות');
  });
  test('שעות ששונו מהתוכנית, או משמרת שכבר עברה: הערך הישן והחדש מוצגים', async ({ boot }) => {
    const warn = 'ייתכן שהשעות הקיימות';
    const page = await boot({ settings, shifts: [dd({ end: '14:20', ddPlanSnapshot: { sourceStart: '06:00', sourceEnd: '14:00' } }), shift({ id: 'past', date: '2026-12-15', end: '15:20' }), shift({ id: 'f', date: '2026-12-21', end: '15:20' })] });
    await open(page, SUN('06:00', '14:00'), msg('06:00', '14:00', '15.12'), msg('06:00', '14:00', '21.12'));
    await expect(desc(page, 0)).toContainText(`${warn} (06:00–14:20) הן שעות בפועל או שעות שהזנת ידנית. אישור יחליף אותן ב-06:00–14:00`);
    await expect(desc(page, 1)).toContainText(`${warn} (06:00–15:20)`);
    await expect(desc(page, 2)).toContainText('מ-15:20 ל-14:00'); await expect(desc(page, 2)).not.toContainText(warn);
    await open(page, msg('06:00', '15:20', '15.12')); await expect(desc(page)).not.toContainText(warn); // בלי שינוי שעות
  });
  test('הוספה שחופפת למשמרת קיימת מציגה ששתיהן ייספרו', async ({ boot }) => {
    const page = await boot({ settings, shifts: [shift({ id: 'x', date: D, start: '05:00', end: '09:00' })] });
    await open(page, msg('08:00', '12:00')); await page.selectOption(field('action'), 'add');
    await expect(desc(page)).toContainText('ושתיהן ייספרו בשכר');
    await page.fill(field('start'), '09:00'); await expect(desc(page)).not.toContainText('ייספרו בשכר');
  });
});

test('כרטיס שדורש הכרעה לא מעומעם וקריא בבהיר ובכהה; כרטיס שהמשתמש ביטל כן מעומעם', async ({ boot }) => {
  const page = await boot({ settings, shifts: [split(), shift({ id: 'n', date: '2026-12-20' })] });
  for (const mode of ['light', 'dark']) {
    await page.evaluate(m => setAppThemeMode(m), mode);
    await open(page, msg('06:00', '14:00'), msg('06:00', '14:00', '20.12')); await page.uncheck(field('selected', 1));
    await page.selectOption(field('action'), 'update:x'); // גם טקסט האזהרה האדום נבדק
    await open(page, msg('06:00', '14:00'), msg('06:00', '14:00', '20.12')); await page.uncheck(field('selected', 1));
    await page.clock.runFor(1000); await page.waitForTimeout(300);
    const measure = () => page.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
      const rgb = (layers) => { c.clearRect(0, 0, 1, 1); layers.forEach(l => { c.fillStyle = l; c.fillRect(0, 0, 1, 1); }); return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3); };
      const lum = v => { const [r, g, b] = v.map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
      const card = document.querySelector('[data-disp-card="0"]'), box = card.querySelector('.disp-existing-box');
      const bg = [getComputedStyle(document.querySelector('.disp-import-sheet')).backgroundColor, getComputedStyle(card).backgroundColor, getComputedStyle(box).backgroundColor];
      return { opacity: getComputedStyle(card).opacity, off: getComputedStyle(document.querySelector('[data-disp-card="1"]')).opacity,
        ratios: [...box.querySelectorAll('.disp-existing-badge,.disp-change-list,.disp-warn-line')].map(el => { const a = lum(rgb([...bg, getComputedStyle(el).color])), b = lum(rgb(bg)); return (Math.max(a, b) + .05) / (Math.min(a, b) + .05); }) };
    });
    let m = await measure();
    expect(m.opacity).toBe('1'); expect(Number(m.off)).toBeLessThan(1);
    await expect(desc(page)).toContainText('לא תישמר עד שתבחר');
    const ratios = m.ratios; await page.selectOption(field('action'), 'update:x'); m = await measure(); ratios.push(...m.ratios);
    expect(ratios.length).toBeGreaterThanOrEqual(5); for (const r of ratios) expect.soft(r, mode).toBeGreaterThan(4.5);
  }
});

test('סיכום: נוספו, עודכנו ולא נשמרו; רשומה זהה שכבר קיימת או שנמחקה בינתיים לא נספרת', async ({ boot }) => {
  const last = page => page.dialogs.at(-1).message;
  const page = await boot({ settings, shifts: [shift({ id: 'x', date: D }), split({ id: 's', date: '2026-12-20' })] });
  await open(page, msg('06:00', '14:00'), msg('06:00', '14:00', '20.12'), msg('06:00', '14:00', '21.12'), msg('06:00', '14:00', '22.12')); await page.uncheck(field('selected', 3));
  await expect(page.locator('#confirmDispatcherImportBtn')).toHaveText('אשר ושמור 2 משמרות'); await save(page);
  expect(last(page)).toBe('הייבוא הסתיים: נוספו 1 · עודכנו 1 · לא נשמרו 2.');

  await open(page, msg('06:00', '14:00', '23.12'), msg('06:00', '14:00', '23.12')); await save(page);
  expect(last(page)).toBe('הייבוא הסתיים: נוספו 1 · עודכנו 0 · לא נשמרו 1.');

  await open(page, msg('06:00', '13:00')); await page.evaluate(() => { shifts = shifts.filter(s => s.id !== 'x'); }); await save(page);
  expect(last(page)).toBe('הייבוא הסתיים: נוספו 0 · עודכנו 0 · לא נשמרו 1.');
  expect((await storedShifts(page)).filter(s => s.date === D)).toEqual([]);
});

test('גם בקריאה ישירה לשמירה, שתי משמרות לא נכתבות על אותה רשומה', async ({ boot }) => {
  const page = await boot({ settings, shifts: [shift({ id: 'x', date: D })] });
  const res = await page.evaluate(d => applyDispatcherShifts([['06:00', '10:00'], ['15:00', '20:00']].map(([start, end]) => ({ date: d, start, end, action: 'update', targetShiftId: 'x' }))), D);
  expect(res).toEqual({ added: 0, updated: 1 });
  expect((await storedShifts(page)).map(s => [s.start, s.end])).toEqual([['06:00', '10:00']]);
});

test('טקסט זדוני בהודעה או במשמרת מוצג כטקסט בלבד', async ({ boot }) => {
  const evil = '<img src=x onerror="window.__x=1">';
  const page = await boot({ settings, shifts: [shift({ id: 'x', date: D, ddType: 'DD', ddNumber: evil, customStartLocation: evil, dispatcherLocationOverride: true, start: evil })] });
  await open(page, msg('06:00', '14:00')); await page.fill(field('notes'), evil); await page.fill(field('startLocation'), evil);
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => [window.__x, document.querySelectorAll('#dispatcherParsedList img').length])).toEqual([undefined, 0]);
});
