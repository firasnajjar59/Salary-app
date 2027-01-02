// ייבוא הודעת סדרן מוואטסאפ. "עכשיו" הוא יום רביעי, 16.12.2026.
const { test, expect, storedShifts, stored, set, KEYS } = require('../helpers/app');
const { shift, trip } = require('../helpers/data');

const parse = (page, text) => page.evaluate(t => DispatcherImport.parseDispatcherMessage(t, new Date()).map(i => [i.date, i.start, i.end, i.dayType, i.startLocation, i.endLocation]), text);

test.describe('פענוח ההודעה', () => {
  test('ימים לפי שם, מחר, תאריך מפורש ומוצ"ש', async ({ boot }) => {
    const page = await boot();
    for (const [text, expected] of [
      ['יום חמישי התייצבות דיפו 06:00 סיום הדסה 14:30', ['2026-12-17', '06:00', '14:30', 'regular', 'דיפו', 'הדסה']],
      ['מחר התייצבות בדיפו בשעה 5:45 סיום 13:00', ['2026-12-17', '05:45', '13:00', 'regular', 'דיפו', '']],
      ['יום שישי התייצבות דיפו 06:00 סיום דיפו 12:00', ['2026-12-18', '06:00', '12:00', 'friday', 'דיפו', 'דיפו']],
      ['מוצ"ש התייצבות דיפו 18:00 סיום דיפו 25:30', ['2026-12-19', '18:00', '01:30', 'saturday', 'דיפו', 'דיפו']],
      ['20.12 התייצבות דיפו 07:00 סיום מלחה 15:00', ['2026-12-20', '07:00', '15:00', 'regular', 'דיפו', 'מלחה']],
      ['3.1 התייצבות דיפו 07:00 סיום מלחה 15:00', ['2027-01-03', '07:00', '15:00', 'regular', 'דיפו', 'מלחה']],
    ]) expect.soft(await parse(page, text), text).toEqual([expected]);
  });

  test('איסוף והתייצבות: המשמרת מתחילה באיסוף', async ({ boot }) => {
    const page = await boot();
    const [r] = await parse(page, 'יום ראשון איסוף מגילו 04:30 התייצבות דיפו 05:00 סיום הדסה 13:00');
    expect(r).toEqual(['2026-12-20', '04:30', '13:00', 'regular', 'איסוף מגילו · דיפו', 'הדסה']);
  });

  test('כמה משמרות בהודעה אחת, ברכות לא נחשבות', async ({ boot }) => {
    const page = await boot();
    const r = await parse(page, 'בוקר טוב\n*יום חמישי התייצבות דיפו 06:00 סיום הדסה 14:00*\n*יום ראשון התייצבות דיפו 14:00*\nסיום הדסה 22:00\nתודה');
    expect(r.map(x => x.slice(0, 3))).toEqual([['2026-12-17', '06:00', '14:00'], ['2026-12-20', '14:00', '22:00']]);
  });

  test('זיהוי הודעת סדרן לעומת טקסט אחר', async ({ boot }) => {
    const page = await boot();
    const l = t => page.evaluate(x => DispatcherImport.looksLikeDispatcherMessage(x), t);
    expect(await l('יום חמישי התייצבות דיפו 06:00 סיום 14:00')).toBe(true);
    for (const t of ['', 'ניפגש ב-20:00?', 'יום חמישי נפלא לכולם', '{"start":"06:00","יום חמישי":1}']) expect.soft(await l(t), t).toBe(false);
  });
});

test.describe('שמירה', () => {
  const MSG = 'יום חמישי התייצבות דיפו 06:00 סיום הדסה 14:30';
  const open = (page, text) => page.evaluate(t => DispatcherImport.openModal(t), text);
  const confirm = page => page.evaluate(() => document.getElementById('confirmDispatcherImportBtn').click());

  test('משמרת חדשה נשמרת עם מיקומים והערות', async ({ boot }) => {
    const page = await boot();
    await open(page, MSG); await confirm(page);
    expect(await storedShifts(page)).toEqual([expect.objectContaining({
      date: '2026-12-17', start: '06:00', end: '14:30', dayType: 'regular', notes: 'התייצבות: דיפו | סיום: הדסה', ddType: '', line: 'red',
      customStartLocation: 'דיפו', customEndLocation: 'הדסה', dispatcherLocationOverride: true, icsSeq: 0, trips: [], reports: [], approvals: [],
    })]);
    expect(page.dialogs.at(-1).message).toBe('הייבוא הסתיים: נוספו 1 · עודכנו 0 · לא נשמרו 0.');
  });

  test('ביום עם משמרת קיימת ברירת המחדל היא עדכון: ה-DD, הסיבובים והדוחות נשארים', async ({ boot }) => {
    const before = shift({ id: 'x', date: '2026-12-17', ddType: 'DD', ddNumber: '10', bonus: '15', trips: [trip({ id: 't' })], reports: [{ id: 'r' }] });
    const page = await boot({ shifts: [before] });
    await open(page, MSG); await confirm(page);
    const list = await storedShifts(page);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'x', start: '06:00', end: '14:30', ddType: 'DD', ddNumber: '10', bonus: '15', icsSeq: 1, trips: [{ id: 't' }], reports: [{ id: 'r' }] });
  });

  test('אפשר לבחור הוספה במקום עדכון, ולבטל סימון', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'x', date: '2026-12-17' })] });
    await open(page, `${MSG}\nיום ראשון התייצבות דיפו 07:00 סיום דיפו 15:00`);
    await page.selectOption('#dispatcherParsedList [data-disp-field="action"][data-idx="0"]', 'add');
    await page.uncheck('#dispatcherParsedList [data-disp-field="selected"][data-idx="1"]');
    await confirm(page);
    expect((await storedShifts(page)).map(s => [s.date, s.start, s.end])).toEqual([['2026-12-17', '06:00', '15:00'], ['2026-12-17', '06:00', '14:30']]);
  });
});

test.describe('זיהוי מהלוח', () => {
  const MSG = 'יום חמישי התייצבות דיפו 06:00 סיום הדסה 14:30';
  const withClipboard = text => ({ permissions: ['clipboard-read', 'clipboard-write'], init: [[t => { navigator.clipboard.readText = async () => t; document.hasFocus = () => true; }, text]] });

  test('הודעת סדרן בלוח מציגה באנר; אחרי "התעלם" היא לא חוזרת', async ({ boot }) => {
    const page = await boot(withClipboard(MSG));
    await page.clock.runFor(1500);
    await expect(page.locator('#dispatcherClipboardBanner')).toBeVisible();
    await page.evaluate(() => document.getElementById('ignoreDispatcherClipboardBtn').click());
    await page.clock.runFor(1000);
    await page.evaluate(() => DispatcherImport.checkClipboardForDispatcher());
    await expect(page.locator('#dispatcherClipboardBanner')).toBeHidden();
    expect(await storedShifts(page) || []).toEqual([]);
  });

  test('כשהזיהוי כבוי הלוח לא נקרא', async ({ boot }) => {
    const o = withClipboard(MSG);
    o.init.push(() => { window.__reads = 0; const r = navigator.clipboard.readText; navigator.clipboard.readText = (...a) => { window.__reads++; return r(...a); }; });
    const page = await boot({ ...o, ls: { [KEYS.clipboard]: '0' } });
    await page.clock.runFor(1500);
    expect(await page.evaluate(() => window.__reads)).toBe(0);
  });
});
