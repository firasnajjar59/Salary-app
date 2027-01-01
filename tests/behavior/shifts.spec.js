// הוספה, עריכה, מחיקה ופעולות מרובות על משמרות, דרך אותם כפתורים שהמשתמש לוחץ עליהם.
const { test, expect, storedShifts, set, recordEvents, events, visible, KEYS } = require('../helpers/app');
const { shift, leave, trip, days } = require('../helpers/data');

const add = async (page, values) => {
  await page.click('#openShiftModal');
  await set(page, values);
  await page.evaluate(() => document.getElementById('addShift').click());
};
const select = (page, ids) => page.evaluate(l => { showAppTab('shifts'); selectedShiftIds.clear(); l.forEach(id => toggleShiftSelection(id, true)); }, ids);

test.describe('טופס משמרת', () => {
  test('הוספה ידנית: נשמרת במבנה הנתונים הקיים', async ({ boot }) => {
    const page = await boot();
    await recordEvents(page);
    await add(page, { date: '2026-12-15', start: '06:00', end: '15:00', notes: ' הערה ', bonus: '25', extraLoopType: 'half', nightLineType: 'to2' });
    const list = await storedShifts(page);
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual({
      id: expect.any(String), date: '2026-12-15', start: '06:00', end: '15:00', splitEnd1: '', splitStart2: '', splitEnd2: '', splitDidNotReturn: false,
      breakMin: '0', notes: 'הערה', dayType: 'auto', leavePayPct: null, bonus: '25', extraLoopType: 'half', nightLineType: 'to2',
      ddType: '', ddNumber: '', line: 'red', icsSeq: 0,
    });
    expect(await visible(page, 'shiftModal')).toBe(false);
    expect(await events(page)).toEqual([{ action: 'upsert', shiftId: list[0].id }]);
    expect(page.errors).toEqual([]);
  });

  test('משמרת זהה לא נשמרת פעמיים, ומשמרת בלי שעות לא נשמרת', async ({ boot }) => {
    const page = await boot();
    const v = { date: '2026-12-15', start: '06:00', end: '15:00' };
    await add(page, v);
    await add(page, v);
    expect(page.dialogs.at(-1).message).toBe('המשמרת הזו כבר קיימת ולא נשמרה שוב.');
    await set(page, { start: '', end: '' });
    await page.evaluate(() => document.getElementById('addShift').click());
    expect(page.dialogs.at(-1).message).toBe('יש למלא התחלה וסיום.');
    expect(await storedShifts(page)).toHaveLength(1);
  });

  test('בחירת DD מעתיקה שעות וסיבובים מתוכננים', async ({ boot }) => {
    const page = await boot();
    await page.click('#openShiftModal');
    await set(page, { date: '2026-12-15' });
    await set(page, { ddPreset: 'DD10' });
    expect(await page.inputValue('#start')).toBe('06:00');
    await page.evaluate(() => document.getElementById('addShift').click());
    const [sh] = await storedShifts(page);
    expect(sh).toMatchObject({ ddType: 'DD', ddNumber: '10', start: '06:00', end: '14:00', dayType: 'auto' });
    expect(sh.trips.map(t => [t.tripType, t.plannedStart, t.plannedEnd, t.plannedRb, t.rb, t.startPoint, t.endPoint])).toEqual([
      ['empty', '06:20', '06:30', 'RB10', '', 'דיפו', 'תחנה א'], ['commercial', '06:30', '07:38', 'RB10', '', 'תחנה א', 'תחנה ב'], ['commercial', '08:20', '09:28', 'RB11', '', 'תחנה ב', 'תחנה א']]);
    expect(sh.plannedEvents.map(e => e.type)).toEqual(['הפסקה']);
    expect(sh.ddPlanSnapshot).toMatchObject({ line: 'red', type: 'DD', number: '10', sourceVersion: 5, hasSchedule: true });
  });

  test('DD של יותר מ-12 שעות מזוהה כפיצול', async ({ boot }) => {
    const page = await boot();
    await page.click('#openShiftModal');
    await set(page, { date: '2026-12-15' });
    await set(page, { ddPreset: 'DD20' });
    expect(await page.inputValue('#dayType')).toBe('split');
  });

  test('פיצול עם שעות מלאות', async ({ boot }) => {
    const page = await boot();
    await add(page, { date: '2026-12-15', dayType: 'split', start: '06:00', end: '10:00', splitStart2: '16:00', splitEnd2: '20:00' });
    expect((await storedShifts(page))[0]).toMatchObject({ dayType: 'split', start: '06:00', splitEnd1: '10:00', splitStart2: '16:00', splitEnd2: '20:00', end: '20:00' });
  });

  test('מחלה לכמה ימים: רישום לכל יום לפי החוק, וימים קיימים מדולגים', async ({ boot }) => {
    const page = await boot({ shifts: [leave('sick', '2026-12-21', 50, { id: 'x' })] });
    await add(page, { date: '2026-12-20', dayType: 'sick', leaveDaysCount: '4' });
    const list = (await storedShifts(page)).map(s => [s.date, s.dayType, s.leavePayPct]).sort();
    expect(list).toEqual([['2026-12-20', 'sick', 0], ['2026-12-21', 'sick', 50], ['2026-12-22', 'sick', 50], ['2026-12-23', 'sick', 100]]);
    expect(page.dialogs.at(-1).message).toBe('נשמרו 3 ימים (1 ימים שכבר היו קיימים דולגו).');
  });

  test('עריכת שעות שומרת סיבובים, דוחות, אישורים ושדות לא מוכרים', async ({ boot }) => {
    const before = shift({ id: 'e1', ddType: 'DD', ddNumber: '10', start: '06:00', end: '14:00', trips: [trip({ id: 't1', startTime: '06:31', endTime: '07:40' })], reports: [{ id: 'r1', type: 'אחר', description: 'x', tripId: 't1' }], approvals: [{ id: 'a1' }], futureField: 7 });
    const page = await boot({ shifts: [before] });
    await page.evaluate(() => editShift('e1'));
    await page.waitForTimeout(50);
    await set(page, { end: '14:30' });
    await page.evaluate(() => document.getElementById('addShift').click());
    expect(await storedShifts(page)).toEqual([{ ...before, end: '14:30', icsSeq: 1 }]);
    expect(page.dialogs).toEqual([]);
  });

  test('החלפת DD במשמרת עם סיבובים מתועדים דורשת אישור', async ({ boot }) => {
    const before = shift({ id: 'e1', ddType: 'DD', ddNumber: '10', start: '06:00', end: '14:00', trips: [trip({ id: 't1', startTime: '06:31' })] });
    const page = await boot({ shifts: [before], dialogs: () => false });
    await page.evaluate(() => editShift('e1'));
    await page.waitForTimeout(50);
    await set(page, { ddPreset: 'DD11' });
    await page.evaluate(() => document.getElementById('addShift').click());
    expect(page.dialogs).toHaveLength(1);
    expect(page.dialogs[0].message).toContain('שינוי DD יחליף את הסיבובים במשמרת');
    expect(await storedShifts(page)).toEqual([before]);
  });
});

test.describe('מחיקה', () => {
  test('מחיקה אחרי אישור בלבד', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'a' }), shift({ id: 'b', date: '2026-12-16' })] });
    page.answer = () => false;
    await page.evaluate(() => deleteShift('a'));
    expect(await storedShifts(page)).toHaveLength(2);
    page.answer = () => true;
    await recordEvents(page);
    await page.evaluate(() => deleteShift('a'));
    expect((await storedShifts(page)).map(s => s.id)).toEqual(['b']);
    expect(await events(page)).toEqual([{ action: 'delete', shiftId: 'a' }]);
  });
});

test.describe('פעולות על כמה משמרות', () => {
  const three = () => [...days('2026-12-14', 3)];

  test('מחיקה מרובה מודיעה על כל משמרת', async ({ boot }) => {
    const page = await boot({ shifts: three() });
    await recordEvents(page);
    await select(page, ['d1', 'd3']);
    await page.evaluate(() => deleteSelectedShifts());
    expect((await storedShifts(page)).map(s => s.id)).toEqual(['d2']);
    expect((await events(page)).map(e => [e.action, e.shiftId])).toEqual([['delete', 'd1'], ['delete', 'd3']]);
  });

  test('החלת תוספות: בונוס לכולם, סיבוב נוסף רק למשמרות עבודה', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'w', notes: 'קיים' }), leave('vacation', '2026-12-16', 100, { id: 'v' })] });
    await select(page, ['w', 'v']);
    await page.evaluate(() => openBulkEditModal());
    await set(page, { bulkAllExtraLoop: 'full', bulkAllBonus: '12.50', bulkAllNote: 'חדש' });
    await page.evaluate(() => document.getElementById('bulkApplyExtrasBtn').click());
    const list = await storedShifts(page);
    expect(list.find(s => s.id === 'w')).toMatchObject({ extraLoopType: 'full', bonus: '12.5', notes: 'קיים · חדש' });
    expect(list.find(s => s.id === 'v')).toMatchObject({ extraLoopType: 'none', bonus: '12.5', notes: 'חדש' });
  });

  test('המרה למחלה: רצף אחוזים לפי חוק', async ({ boot }) => {
    const page = await boot({ shifts: days('2026-12-14', 4) });
    await select(page, ['d1', 'd2', 'd3', 'd4']);
    await page.evaluate(() => convertSelectedToLeave('sick'));
    expect((await storedShifts(page)).map(s => [s.dayType, s.leavePayPct, s.start, s.end])).toEqual([
      ['sick', 0, '', ''], ['sick', 50, '', ''], ['sick', 50, '', ''], ['sick', 100, '', '']]);
  });

  test('שכפול בשבוע קדימה: בלי סיבובים מתועדים ועם מזהים חדשים', async ({ boot }) => {
    const src = shift({ id: 'a', ddType: 'DD', ddNumber: '10', start: '06:00', end: '14:00', reports: [{ id: 'r' }], trips: [trip({ startTime: '06:31', endTime: '07:39', rb: 'RB10' })] });
    const page = await boot({ shifts: [src] });
    await select(page, ['a']);
    await page.evaluate(() => { openBulkEditModal(); document.getElementById('bulkDuplicateBtn').click(); });
    const copy = (await storedShifts(page)).find(s => s.id !== 'a');
    expect(copy).toMatchObject({ date: '2026-12-22', ddNumber: '10', start: '06:00', end: '14:00' });
    expect(copy.trips).toHaveLength(3);
    expect(copy.trips.every(t => !t.startTime && !t.rb)).toBe(true);
    expect(copy.reports || []).toEqual([]);
  });

  test('עריכה מרובה של שעות שומרת את שאר השדות', async ({ boot }) => {
    const list = [shift({ id: 'a', reports: [{ id: 'r' }], bonus: '9' })];
    const page = await boot({ shifts: list });
    await select(page, ['a']);
    await page.evaluate(() => { openBulkEditModal(); document.querySelector('#bulkEditList .be-end').value = '16:00'; saveBulkEditPerShift(); });
    expect(await storedShifts(page)).toEqual([{ ...list[0], end: '16:00', icsSeq: 1 }]);
  });
});

test.describe('הזנה חודשית', () => {
  test('בחירת DD ליום יוצרת משמרת, והרצה חוזרת לא מכפילה', async ({ boot }) => {
    const page = await boot();
    const save = () => page.evaluate(() => {
      const row = [...document.querySelectorAll('#monthlyEntryList .bulk-row')].find(r => r.dataset.bulkDate === '2026-12-21');
      row.querySelector('.bulk-dd-select').value = 'DD10';
      saveMonthlyEntry();
    });
    const open = async () => { await page.evaluate(() => { document.getElementById('openMonthlyEntry').click(); }); await page.waitForTimeout(100); };
    await open(); await save();
    await open(); await save();
    const list = await storedShifts(page);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ date: '2026-12-21', ddType: 'DD', ddNumber: '10', start: '06:00', end: '14:00' });
    expect(list[0].trips).toHaveLength(3);
  });
});

test.describe('תצוגה', () => {
  test('רשימת המשמרות, סינון לפי חודש וחיפוש DD', async ({ boot }) => {
    const page = await boot({ shifts: [...days('2026-12-01', 3, { ddType: 'DD', ddNumber: '10' }), shift({ id: 'nov', date: '2026-11-10', ddType: 'DD', ddNumber: '11' })] });
    await page.click('.tab[data-tab="shifts"]');
    const ids = () => page.evaluate(() => getFilteredShifts().map(s => s.id).sort());
    await set(page, { shiftMonthFilter: '2026-12' });
    expect(await ids()).toEqual(['d1', 'd2', 'd3']);
    await set(page, { shiftSearchAllMonths: true, shiftDdSearch: 'DD11' });
    expect(await ids()).toEqual(['nov']);
  });

  test('כל המסכים נפתחים בלי שגיאות', async ({ boot }) => {
    const page = await boot({ shifts: [...days('2026-12-01', 16), leave('sick', '2026-12-17', 50, { id: 'sk' }), shift({ id: 'sp', date: '2026-12-18', dayType: 'split', splitEnd1: '10:00', splitStart2: '16:00', splitEnd2: '20:00', end: '20:00' })] });
    for (const tab of ['mainDashboard', 'todayDashboard', 'shifts', 'summary', 'payslip', 'companyComparePage', 'settings']) {
      await page.evaluate(t => showAppTab(t), tab);
      expect.soft(await visible(page, tab), tab).toBe(true);
    }
    for (const id of ['d1', 'sk', 'sp']) await page.evaluate(i => openShiftDetails(i), id);
    await page.evaluate(() => openDayDetails('2026-12-17'));
    expect(page.errors).toEqual([]);
  });
});
