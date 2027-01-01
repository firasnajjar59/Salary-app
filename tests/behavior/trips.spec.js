// סיבובים: התחלה, סיום, חישוב איחור, עריכה ומחיקה. "עכשיו" הוא 16.12.2026 בשעה 10:00.
const { test, expect, storedShifts, set, KEYS } = require('../helpers/app');
const { shift, trip } = require('../helpers/data');

const today = (trips, o = {}) => shift({ id: 'sh', date: '2026-12-16', start: '06:00', end: '15:00', trips, ...o });
const planned = (o = {}) => trip({ id: 't1', source: 'dd', plannedStart: '10:00', plannedEnd: '11:08', plannedRb: 'RB10', ...o });

test.describe('התחלה וסיום', () => {
  test('התחלה שומרת את השעה הנוכחית ומסמנת סיבוב פעיל', async ({ boot }) => {
    const page = await boot({ shifts: [today([planned()])] });
    await page.evaluate(() => startPlannedTripNow('sh', 't1'));
    expect((await storedShifts(page))[0].trips[0]).toMatchObject({ startTime: '10:00', endTime: '', active: true, timingStatus: 'active' });
    expect(await page.evaluate(() => activeTripRecord().trip.id)).toBe('t1');
  });

  test('אי אפשר להתחיל סיבוב שני בזמן שסיבוב פעיל', async ({ boot }) => {
    const page = await boot({ shifts: [today([planned({ startTime: '09:50', active: true }), planned({ id: 't2' })])] });
    await page.evaluate(() => startPlannedTripNow('sh', 't2'));
    expect(page.dialogs.at(-1).message).toContain('כבר קיים סיבוב פעיל שהתחיל ב־09:50');
    expect((await storedShifts(page))[0].trips[1].startTime).toBe('');
  });

  for (const [name, plannedEnd, status, minutes] of [['בזמן', '10:00', 'on_time', 0], ['באיחור', '09:52', 'late', 8], ['בהקדמה', '10:05', 'early', 5]])
    test(`סיום ${name} לפי שעת הסיום המתוכננת`, async ({ boot }) => {
      const page = await boot({ shifts: [today([planned({ plannedStart: '08:50', plannedEnd, startTime: '08:50', active: true })])] });
      await page.evaluate(() => finishActiveTripNow('sh', 't1'));
      expect((await storedShifts(page))[0].trips[0]).toMatchObject({ endTime: '10:00', active: false, timingStatus: status, varianceMinutes: minutes });
    });

  test('נסיעה ריקה מסתיימת בלי חישוב איחור', async ({ boot }) => {
    const page = await boot({ shifts: [today([planned({ tripType: 'empty', plannedEnd: '09:00', startTime: '08:50', active: true })])] });
    await page.evaluate(() => finishActiveTripNow('sh', 't1'));
    expect((await storedShifts(page))[0].trips[0]).toMatchObject({ endTime: '10:00', timingStatus: 'not_applicable', varianceMinutes: 0 });
  });
});

test.describe('חישוב זמנים', () => {
  test('בלי שעה מתוכננת: לפי 68 דקות עם סטייה של דקה', async ({ boot }) => {
    const page = await boot();
    const t = (a, b) => page.evaluate(x => { const r = tripTimingFromDuration(x[0], x[1], 'red'); return [r.status, r.minutes]; }, [a, b]);
    expect(await t('08:00', '09:08')).toEqual(['on_time', 0]);
    expect(await t('08:00', '09:09')).toEqual(['on_time', 0]);
    expect(await t('08:00', '09:10')).toEqual(['late', 2]);
    expect(await t('08:00', '09:06')).toEqual(['early', 2]);
    expect(await t('23:30', '00:38')).toEqual(['on_time', 0]);
  });

  test('סיבוב שמסתיים אחרי חצות', async ({ boot }) => {
    const page = await boot();
    const r = await page.evaluate(() => tripTimingAgainstPlannedEnd({ plannedStart: '23:30', plannedEnd: '00:38', endTime: '00:41' }, { start: '22:00' }));
    expect(r).toEqual({ status: 'late', minutes: 3 });
  });

  test('הסיבוב הבא נבחר לפי סדר המשמרת, גם אחרי חצות', async ({ boot }) => {
    const page = await boot();
    const id = await page.evaluate(() => nextUnstartedPlannedTrip({ start: '22:00', trips: [{ id: 'b', plannedStart: '01:00' }, { id: 'a', plannedStart: '23:30' }] }).id);
    expect(id).toBe('a');
  });
});

test.describe('חלון עריכת סיבוב', () => {
  test('הוספת סיבוב שהסתיים', async ({ boot }) => {
    const page = await boot({ shifts: [today([])] });
    await page.evaluate(() => openTripModal('sh'));
    await set(page, { tripType: 'commercial', tripRb: 'RB7', tripTrainNumber: '12' });
    await set(page, { tripPlannedStartTime: '07:00', tripPlannedEndTime: '08:08', tripStartTime: '07:02' });
    await set(page, { tripEndTime: '08:13' });
    await page.evaluate(() => document.getElementById('saveTripBtn').click());
    expect((await storedShifts(page))[0].trips).toEqual([expect.objectContaining({ source: 'manual', rb: 'RB7', trainNumber: '12', startTime: '07:02', endTime: '08:13', active: false, timingStatus: 'late', varianceMinutes: 5 })]);
  });

  test('בלי שעת התחלה כלל הסיבוב לא נשמר', async ({ boot }) => {
    const page = await boot({ shifts: [today([])] });
    await page.evaluate(() => openTripModal('sh'));
    await set(page, { tripStartTime: '', tripPlannedStartTime: '' });
    await page.evaluate(() => document.getElementById('saveTripBtn').click());
    expect(page.dialogs.at(-1).message).toContain('יש להזין לפחות שעת התחלה');
    expect((await storedShifts(page))[0].trips).toEqual([]);
  });

  test('מחיקת סיבוב משאירה את הדוח ומנתקת את הקישור', async ({ boot }) => {
    const page = await boot({ shifts: [today([planned()], { reports: [{ id: 'r', type: 'אחר', description: 'x', eventTime: '10:00', tripId: 't1' }] })] });
    await page.evaluate(() => deleteTrip('sh', 't1'));
    const [sh] = await storedShifts(page);
    expect(sh.trips).toEqual([]);
    expect(sh.reports[0]).toMatchObject({ id: 'r', tripId: '' });
  });
});

test.describe('דוחות נהג', () => {
  test('הוספה, עריכה ומחיקה של דוח', async ({ boot }) => {
    const page = await boot({ shifts: [today([planned()])] });
    await page.evaluate(() => openReportModal('sh', '', 't1'));
    const type = await page.evaluate(() => [...document.getElementById('reportType').options].map(o => o.value).find(Boolean));
    await set(page, { reportEventTime: '10:20', reportType: type, reportDescription: 'תיאור' });
    await page.evaluate(() => document.getElementById('saveReportBtn').click());
    const [r] = (await storedShifts(page))[0].reports;
    expect(r).toMatchObject({ type, eventTime: '10:20', description: 'תיאור', tripId: 't1' });
    await page.evaluate(id => openReportModal('sh', id), r.id);
    await set(page, { reportDescription: 'עודכן' });
    await page.evaluate(() => document.getElementById('saveReportBtn').click());
    expect((await storedShifts(page))[0].reports[0]).toMatchObject({ id: r.id, description: 'עודכן' });
    await page.evaluate(id => deleteDriverReport('sh', id), r.id);
    expect((await storedShifts(page))[0].reports).toEqual([]);
  });
});
