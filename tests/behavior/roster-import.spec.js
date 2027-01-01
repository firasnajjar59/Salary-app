// ייבוא רוסטר: קודי DD, זיהוי שם, פענוח PDF, JSON מ-AI, תצוגה מקדימה ושמירה.
const { test, expect, storedShifts, set, KEYS } = require('../helpers/app');
const { shift, leave } = require('../helpers/data');

const DAYS = ['13.12', '14.12', '15.12', '18.12'];
const ROWS = [[7, 'לדוגמה נהג', ['DD10', '', 'L3_DD3', 'DD50']], [12, 'בדיקה דנה', ['', 'DDR1', 'DD11', '']]];
// עמוד רוסטר כפי ש-pdf.js מחזיר אותו: טקסט עם מיקום
function rosterPage() {
  const at = (str, x, y) => ({ str, x, y, w: str.length * 5 });
  const col = i => 200 + i * 60;
  return [{ page: 1, width: 600, height: 400, items: [
    at('Roster 13.12.2026 - 18.12.2026', 50, 20), ...DAYS.map((d, i) => at(d, col(i), 60)),
    ...ROWS.flatMap(([no, name, codes], r) => [at(String(no), 20, 100 + r * 20), at(name, 60, 100 + r * 20), ...codes.map((c, i) => c && at(c, col(i), 100 + r * 20)).filter(Boolean)]),
  ] }];
}
const openJson = async (page, body) => {
  await page.evaluate(() => { openRosterImportModal(); document.querySelector('[data-roster-tab="ai"]').click(); });
  await set(page, { rosterJsonInput: typeof body === 'string' ? body : JSON.stringify(body) });
  await page.evaluate(() => document.getElementById('parseRosterJsonBtn').click());
};
const preview = page => page.evaluate(() => [...document.querySelectorAll('#rosterPreviewList .roster-row')].map(r => [r.querySelector('.roster-code').textContent, r.querySelector('input').checked, r.querySelector('input').disabled]));

test.describe('פענוח', () => {
  test('קודי DD וקידומות קו', async ({ boot }) => {
    const page = await boot();
    const p = (c, l) => page.evaluate(x => { const r = RosterImport.parseDutyCode(...x); return r && [r.line, r.ddType, r.ddNumber, r.code]; }, [c, l]);
    expect(await p('DD10')).toEqual(['red', 'DD', '10', 'DD10']);
    expect(await p('L1_DD10')).toEqual(['red', 'DD', '10', 'DD10']);
    expect(await p('l3-dd3')).toEqual(['yellow', 'DD', '3', 'L3_DD3']);
    expect(await p('DDR 1')).toEqual(['red', 'DDR', '1', 'DDR1']);
    expect(await p('DD3', 'yellow')).toEqual(['yellow', 'DD', '3', 'L3_DD3']);
    expect(await p('L9_DD4')).toEqual(['l9', 'DD', '4', 'L9_DD4']);
    for (const bad of ['', 'OFF', 'DD', 'X10']) expect.soft(await p(bad), bad).toBe(null);
  });

  test('התאמת שם נהג: סדר הפוך, אותיות סופיות וגרשיים', async ({ boot }) => {
    const page = await boot();
    const s = (a, b) => page.evaluate(x => RosterImport.scoreDriverNameMatch(...x), [a, b]);
    expect(await s('נהג לדוגמה', 'נהג לדוגמה')).toBe(100);
    expect(await s('נהג לדוגמה', 'לדוגמה נהג')).toBe(95);
    expect(await s('נהג לדוגמה', 'לדוגמה נהג שלישי')).toBe(88);
    expect(await s('נהג לדו', 'לדוגמה נהג')).toBe(80);
    expect(await s('ג׳ורג', "ג'ורג")).toBe(100);
    expect(await s('נהג לדוגמה', 'בדיקה דנה')).toBe(0);
  });

  test('טבלת PDF: נהגים, תאריכים וקודים', async ({ boot }) => {
    const page = await boot();
    const r = await page.evaluate(p => RosterImport.parseRosterPages(p).drivers.map(d => [d.no, d.name, [...d.shifts]]), rosterPage());
    expect(r).toEqual([
      [7, 'לדוגמה נהג', [['2026-12-13', 'DD10'], ['2026-12-15', 'L3_DD3'], ['2026-12-18', 'DD50']]],
      [12, 'בדיקה דנה', [['2026-12-14', 'DDR1'], ['2026-12-15', 'DD11']]]]);
  });

  test('טקסט שאינו מיושר בדיוק באותה שורה עדיין מזוהה כשורה אחת', async ({ boot }) => {
    const page = await boot();
    const pages = rosterPage();
    pages[0].items = pages[0].items.map((i, n) => ({ ...i, y: i.y + (n % 3) })); // סטייה של עד 2 נקודות, כמו בקבצים אמיתיים
    const r = await page.evaluate(p => RosterImport.parseRosterPages(p).drivers.map(d => [d.no, d.shifts.size]), pages);
    expect(r).toEqual([[7, 3], [12, 2]]);
  });

  test('רוסטר שחוצה שנה: דצמבר וינואר מקבלים את השנה הנכונה', async ({ boot }) => {
    const page = await boot();
    const pages = rosterPage();
    pages[0].items = pages[0].items.map(i => ({ ...i, str: i.str.replace('Roster 13.12.2026 - 18.12.2026', 'Roster 28.12.2026 - 03.01.2027').replace(/^13\.12$/, '30.12').replace(/^14\.12$/, '31.12').replace(/^15\.12$/, '01.01').replace(/^18\.12$/, '02.01') }));
    const dates = await page.evaluate(p => [...RosterImport.parseRosterPages(p).drivers[0].shifts.keys()], pages);
    expect(dates).toEqual(['2026-12-30', '2027-01-01', '2027-01-02']);
  });

  test('JSON מ-AI: עם גדר קוד, כמערך, ותאריך בפורמט ישראלי', async ({ boot }) => {
    const page = await boot();
    const p = t => page.evaluate(x => { try { return RosterImport.parseAiRosterJson(x).entries.map(([d, e]) => [d, e.code]); } catch (e) { return e.message; } }, t);
    expect(await p('הנה:\n```json\n{"driver":"א","shifts":[{"date":"2026-12-14","code":"DD11"},{"date":"13.12.2026","code":"L3_DD3"}]}\n```')).toEqual([['2026-12-13', 'L3_DD3'], ['2026-12-14', 'DD11']]);
    expect(await p('[{"date":"2026-12-14","ddType":"DD","ddNumber":3,"line":"yellow"}]')).toEqual([['2026-12-14', 'L3_DD3']]);
    expect(await p('{לא תקין')).toContain('אינו JSON תקין');
    expect(await p('{"shifts":[]}')).toContain('לא נמצאה רשימת shifts');
  });
});

test.describe('ייבוא', () => {
  const BODY = { driver: 'נהג לדוגמה', shifts: [{ date: '2026-12-13', code: 'DD10' }, { date: '2026-12-15', code: 'L3_DD3' }, { date: '2026-12-16', code: 'DD99' }, { date: '2026-12-17', code: 'DD11' }, { date: '2026-12-14', code: 'DD20' }] };

  test('תצוגה מקדימה: חדש מסומן, קיים לא מסומן, חסר ב-DD חסום', async ({ boot }) => {
    const page = await boot({ shifts: [leave('vacation', '2026-12-17', 100, { id: 'v' })] });
    await openJson(page, BODY);
    expect(await preview(page)).toEqual([['DD10', true, false], ['DD20', true, false], ['L3_DD3', true, false], ['DD99', false, true], ['DD11', false, false]]);
  });

  test('אישור שומר משמרות עם סיבובים ולא דורס קיימות', async ({ boot }) => {
    const exists = leave('vacation', '2026-12-17', 100, { id: 'v' });
    const page = await boot({ shifts: [exists] });
    await openJson(page, BODY);
    await page.evaluate(() => document.getElementById('confirmRosterImportBtn').click());
    const list = (await storedShifts(page)).sort((a, b) => a.date.localeCompare(b.date));
    expect(list.map(s => [s.date, s.line, s.ddType + s.ddNumber, s.start, s.end, s.dayType, (s.trips || []).length])).toEqual([
      ['2026-12-13', 'red', 'DD10', '06:00', '14:00', 'auto', 3], ['2026-12-14', 'red', 'DD20', '06:00', '20:00', 'split', 1],
      ['2026-12-15', 'yellow', 'DD3', '07:00', '15:00', 'auto', 1], ['2026-12-17', 'red', '', '', '', 'vacation', 0]]);
    expect(list[3]).toEqual(exists);
    expect(page.dialogs.at(-1).message).toContain('נוספו 3 משמרות חדשות');
    expect(page.dialogs.at(-1).message).toContain('1 משמרות לא נמצאו בטבלת ה-DD');
  });

  test('תאריך מחוץ לתוקף טבלת ה-DD דורש אישור', async ({ boot }) => {
    const page = await boot({ dialogs: () => false });
    await openJson(page, { shifts: [{ date: '2027-03-02', code: 'DD10' }] });
    await page.evaluate(() => document.getElementById('confirmRosterImportBtn').click());
    expect(page.dialogs[0].message).toContain('התראת תאריך תוקף DD');
    expect(await storedShifts(page) || []).toEqual([]);
  });

  test('קובץ PDF אמיתי נקרא במכשיר והנהג השמור נבחר', async ({ boot, browser }) => {
    // נוצר כאן PDF עם טבלה בדויה, ועובר דרך pdf.js שבמאגר
    const ctx = await browser.newContext(); const maker = await ctx.newPage();
    const cell = (t, x, y) => `<div style="position:absolute;left:${x}px;top:${y}px;white-space:pre;direction:${/[א-ת]/.test(t) ? 'rtl' : 'ltr'}">${t}</div>`;
    await maker.setContent(`<body style="font:12px sans-serif">${rosterPage()[0].items.map(i => cell(i.str, i.x, i.y)).join('')}</body>`);
    const pdf = await maker.pdf({ width: '700px', height: '400px' }); await ctx.close();
    const page = await boot({ settings: { rosterDriverName: 'נהג לדוגמה' } });
    await page.evaluate(() => openRosterImportModal());
    await page.setInputFiles('#rosterPdfFileInput', { name: 'roster.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(page.locator('#rosterPdfStatus')).toContainText('נמצאו 2 נהגים', { timeout: 15000 });
    await expect(page.locator('#rosterDriverMatchMsg')).toContainText('זוהה אוטומטית');
    expect((await preview(page)).map(r => r[0])).toEqual(['DD10', 'L3_DD3', 'DD50']);
  });
});
