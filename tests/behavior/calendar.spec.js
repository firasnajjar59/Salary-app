// לוח שנה: חגים ומועדים, אירועים אישיים, תצוגת הלוח וייצוא ליומן (ICS).
const fs = require('fs');
const { test, expect, stored, storedShifts, set, KEYS } = require('../helpers/app');
const { shift, leave, days } = require('../helpers/data');

const names = (page, date, kind) => page.evaluate(([d, k]) => calendarEventsForDate(d).filter(e => !k || e.kind === k).map(e => e.name), [date, kind]);

test.describe('חגים ומועדים', () => {
  test('חגי ישראל, כולל פורים בשנה מעוברת', async ({ boot }) => {
    const page = await boot();
    for (const [d, n] of [['2026-09-12', 'ראש השנה'], ['2026-09-13', 'ראש השנה'], ['2026-09-21', 'יום כיפור'], ['2026-09-26', 'סוכות'], ['2026-12-05', 'חנוכה'], ['2027-03-23', 'פורים'], ['2027-04-22', 'פסח']])
      expect.soft(await names(page, d, 'jewish'), d).toEqual([n]);
  });

  test('ימי הזיכרון ויום העצמאות מוקדמים או נדחים לפי החוק', async ({ boot }) => {
    const page = await boot();
    const MEM = 'יום הזיכרון לחללי מערכות ישראל', IND = 'יום העצמאות', SHOAH = 'יום הזיכרון לשואה ולגבורה';
    for (const [d, n] of [['2024-05-13', MEM], ['2024-05-14', IND], ['2025-04-30', MEM], ['2025-05-01', IND], ['2026-04-21', MEM], ['2026-04-22', IND], ['2026-04-14', SHOAH], ['2027-05-12', IND]])
      expect.soft(await names(page, d, 'national'), d).toEqual([n]);
  });

  test('חגים נוצריים ומוסלמיים', async ({ boot }) => {
    const page = await boot();
    expect(await page.evaluate(() => [2026, 2027].map(y => [easterWestern(y), easterOrthodox(y)]))).toEqual([['2026-04-05', '2026-04-12'], ['2027-03-28', '2027-05-02']]);
    expect(await names(page, '2026-12-25', 'christian')).toEqual(['חג המולד']);
    // הלוח ההיג'רי מחושב בדפדפן, ולכן מותר הבדל של יום
    const near = (n, from) => page.evaluate(([x, f]) => [0, 1, 2].some(i => muslimEvent(addDaysIso(f, i)).some(e => e.name === x)), [n, from]);
    expect(await near('עיד אל־פיטר', '2026-03-19')).toBe(true);
    expect(await near('עיד אל־אדחא', '2026-05-26')).toBe(true);
  });

  test('כיבוי סוג מועד בהגדרות מסתיר אותו ונשמר', async ({ boot }) => {
    const page = await boot();
    await page.evaluate(() => setCalendarPref('christian', false));
    expect(await names(page, '2026-12-25', 'christian')).toEqual([]);
    expect((await stored(page, KEYS.calPrefs)).christian).toBe(false);
  });
});

test.describe('אירועים אישיים', () => {
  test('הוספה, עריכה ומחיקה', async ({ boot }) => {
    const page = await boot();
    const click = id => page.evaluate(i => document.getElementById(i).click(), id);
    const saveId = await page.evaluate(() => [...document.querySelectorAll('#personalEventModal button')].find(b => /savePersonalEvent/.test(b.getAttribute('onclick') || '') || b.id === 'savePersonalEventBtn').id);
    await page.evaluate(() => openPersonalEventModal('2026-12-20'));
    await set(page, { personalEventTitle: 'תור', personalEventType: 'appointment', personalEventStart: '09:00', personalEventEnd: '10:00' });
    await (saveId ? click(saveId) : page.evaluate(() => savePersonalEvent()));
    const [ev] = await stored(page, KEYS.events);
    expect(ev).toMatchObject({ date: '2026-12-20', title: 'תור', type: 'appointment', startTime: '09:00', endTime: '10:00' });
    expect(await names(page, '2026-12-20', 'personal')).toEqual(['תור']);
    await page.evaluate(id => openPersonalEventModal('2026-12-20', id), ev.id);
    await set(page, { personalEventTitle: 'תור חדש' });
    await page.evaluate(() => savePersonalEvent());
    expect(await stored(page, KEYS.events)).toEqual([expect.objectContaining({ id: ev.id, title: 'תור חדש', createdAt: ev.createdAt })]);
    await page.evaluate(id => openPersonalEventModal('2026-12-20', id), ev.id);
    await click('deletePersonalEventBtn');
    expect(await stored(page, KEYS.events)).toEqual([]);
  });
});

test.describe('תצוגה', () => {
  test('לחיצה על יום בלוח פותחת את פרטי היום והמשמרת', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'a', date: '2026-12-15', ddType: 'DD', ddNumber: '10' })] });
    await page.locator('#calendarGrid [data-calendar-date="2026-12-15"]').first().click();
    await expect(page.locator('#dayDetailsPage')).toBeVisible();
    await expect(page.locator('#dayDetailsContent .day-shift-card')).toContainText('DD10');
    expect(await page.evaluate(() => location.hash)).toContain('2026-12-15');
  });

  test('תצוגת שבוע מציגה את משמרות השבוע', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ date: '2026-12-15' }), shift({ date: '2026-12-25' })] });
    await page.evaluate(() => document.querySelector('[data-cal-view="week"]').click());
    const text = await page.evaluate(() => [...document.querySelectorAll('.cal-week-hours')].map(x => x.textContent).join('|'));
    expect(text).toContain('06:00');
    expect(text.match(/06:00/g)).toHaveLength(1);
  });
});

test.describe('ייצוא ליומן', () => {
  const unfold = s => s.split('\r\n');

  test('משמרת בודדת: מזהה קבוע, שעות, תזכורת וסיום אחרי חצות', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'n1', date: '2026-12-15', start: '22:00', end: '06:00', ddType: 'DD', ddNumber: '12', icsSeq: 3, notes: 'א, ב; ג' })] });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => exportSingleShiftToIcs('n1'))]);
    expect(dl.suggestedFilename()).toBe('shift-2026-12-15-DD12.ics');
    const lines = unfold(fs.readFileSync(await dl.path(), 'utf8'));
    expect(lines).toEqual(expect.arrayContaining(['BEGIN:VCALENDAR', 'UID:shift-n1@salary-app.local', 'SEQUENCE:3', 'DTSTART:20261215T220000', 'DTEND:20261216T060000', 'SUMMARY:משמרת DD12 (קו אדום)', 'TRIGGER:-PT60M']));
    expect(lines.find(l => l.startsWith('DESCRIPTION:סידור'))).toContain('א\\, ב\\; ג');
    expect((await storedShifts(page))[0].icsExportedSeq).toBe(3);
  });

  test('ייצוא חודש: רק החודש הנבחר, והיעדרות כאירוע יום שלם בלי תזכורת', async ({ boot }) => {
    const page = await boot({ shifts: [...days('2026-12-01', 2), leave('sick', '2026-12-03', 50, { id: 'sk' }), shift({ id: 'nov', date: '2026-11-30' })] });
    await page.evaluate(() => showAppTab('shifts'));
    await set(page, { shiftMonthFilter: '2026-12' });
    const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => document.getElementById('exportMonthIcsBtn').click())]);
    expect(dl.suggestedFilename()).toBe('shifts-2026-12.ics');
    const body = fs.readFileSync(await dl.path(), 'utf8');
    expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(3);
    expect(body.match(/BEGIN:VALARM/g)).toHaveLength(2);
    const lines = unfold(body);
    expect(lines).toEqual(expect.arrayContaining(['DTSTART;VALUE=DATE:20261203', 'DTEND;VALUE=DATE:20261204', 'SUMMARY:יום מחלה (50%)']));
  });
});
