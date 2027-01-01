// טבלאות DD: איתור לפי יום וקו, עדכון מהשרת, גרסה קודמת וסנכרון חודשי.
const { test, expect, stored, storedShifts, KEYS, set } = require('../helpers/app');
const { shift, trip, ddTables, DD_TABLES, WEEKDAY, duty, act, COMMERCIAL } = require('../helpers/data');

const SERVER_TABLE = (version, o = {}) => ({ ...ddTables({ version, ...o }), version });

test.describe('איתור DD', () => {
  test('ימי שני עד חמישי נופלים לטבלת יום ראשון; שישי ושבת לא', async ({ boot }) => {
    const page = await boot();
    const list = d => page.evaluate(x => allDdForDate(x, 'red').map(r => r.type + r.number), d);
    const weekday = ['DD10', 'DD11', 'DD12', 'DD20', 'DDR1'];
    for (const d of ['2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17']) expect.soft(await list(d), d).toEqual(weekday);
    expect(await list('2026-12-18')).toEqual(['DD50', 'DDR1']);
    expect(await list('2026-12-19')).toEqual(['DDR1']);
  });

  test('קו צהוב, DDR ומספר שלא קיים', async ({ boot }) => {
    const page = await boot();
    const t = (...a) => page.evaluate(x => { const r = resolveDdTemplate(...x); return r && [r.start, r.end]; }, a);
    expect(await t('2026-12-15', 'DD', '3', 'yellow')).toEqual(['07:00', '15:00']);
    expect(await t('2026-12-15', 'DDR', '1', 'red')).toEqual(['05:00', '13:00']);
    expect(await t('2026-12-15', 'DD', '999', 'red')).toBe(null);
    expect(await t('2026-12-19', 'DD', '10', 'red')).toBe(null);
  });

  test('שעות מבצעיות מעל 24 הופכות לשעון רגיל', async ({ boot }) => {
    const page = await boot();
    expect(await page.evaluate(() => ['30:30', '24:00', '06:00'].map(operationalToClock))).toEqual(['06:30', '00:00', '06:00']);
    const trips = await page.evaluate(() => snapshotDdPlan('2026-12-15', 'DD', '12', 'red').trips.map(t => [t.plannedStart, t.plannedEnd]));
    expect(trips).toEqual([['23:30', '00:38'], ['01:00', '02:08']]);
  });

  test('טבלה במבנה הישן (week / thursday / ddr) נטענת לקו האדום', async ({ boot }) => {
    const page = await boot({ ls: { [KEYS.ddTables]: { week: [{ type: 'DD', number: '7', start: '06:10', end: '14:10' }], thursday: [{ type: 'DD', number: '8', start: '07:10', end: '15:10' }], ddr: [{ number: '2', start: '05:00', end: '13:00' }] } } });
    const list = d => page.evaluate(x => allDdForDate(x, 'red').map(r => r.type + r.number), d);
    expect(await list('2026-12-15')).toEqual(['DD7', 'DDR2']);
    expect(await list('2026-12-17')).toEqual(['DD8', 'DDR2']);
  });

  test('קובץ dd.json שבמאגר תקין ונטען במלואו', async ({ boot, server }) => {
    const page = await boot();
    const r = await page.evaluate(async () => {
      const raw = await (await fetch('dd.json')).json(); saveDdTables(raw);
      const count = t => Object.fromEntries(Object.entries(t.lines).map(([k, l]) => [k, Object.values(l.days).reduce((n, d) => n + d.length, l.ddr.length)]));
      return { raw: count(raw), loaded: count(getDdTables()), version: raw.version };
    });
    expect(r.loaded).toEqual(r.raw);
    expect(r.version).toBeGreaterThan(0);
  });
});

test.describe('עדכון מהשרת', () => {
  test('גרסה חדשה בשרת מציגה הצעה לעדכון; אותה גרסה לא', async ({ boot, server }) => {
    const page = await boot({ ls: { [KEYS.ddVersion]: '5' } });
    server.override('/dd.json', () => ({ body: JSON.stringify(SERVER_TABLE(5)) }));
    await page.evaluate(() => { closeDdUpdatePrompt(); return checkDdServerUpdate(); });
    await expect(page.locator('#ddUpdateModal')).toBeHidden();
    server.override('/dd.json', () => ({ body: JSON.stringify(SERVER_TABLE(6)) }));
    await page.evaluate(() => checkDdServerUpdate());
    await expect(page.locator('#ddUpdateMessage')).toContainText('גרסה 6');
  });

  test('העדכון שומר את הטבלה הקודמת לתאריכים ישנים, ולא נוגע במשמרות', async ({ boot, server }) => {
    const sh = shift({ id: 'a', ddType: 'DD', ddNumber: '11', start: '14:00', end: '22:30' });
    const page = await boot({ shifts: [sh], ls: { [KEYS.ddVersion]: '5' }, dialogs: () => false });
    const next = SERVER_TABLE(6, { period: '01.01.2027 -31.01.2027', weekday: [duty('10', '07:00', '15:00', [act(COMMERCIAL, '07:30', '08:38', 'תחנה א', 'תחנה ב')])] });
    server.override('/dd.json', () => ({ body: JSON.stringify(next) }));
    expect(await page.evaluate(() => updateDdFromServer())).toBe(true);
    expect(await stored(page, KEYS.ddVersion)).toBe(6);
    expect((await stored(page, KEYS.ddPrev)).sourceVersion).toBe(5);
    const start = d => page.evaluate(x => resolveDdTemplate(x, 'DD', '10', 'red').start, d);
    expect(await start('2026-12-15')).toBe('06:00');
    expect(await start('2027-01-12')).toBe('07:00');
    expect(await storedShifts(page)).toEqual([sh]);
  });

  test('כשל ברשת או קובץ ריק משאירים את הטבלה הקיימת', async ({ boot, server }) => {
    const page = await boot({ ls: { [KEYS.ddVersion]: '5' } });
    const before = await stored(page, KEYS.ddTables);
    for (const r of [{ status: 500 }, { body: '{}' }, { body: 'לא JSON' }]) {
      server.override('/dd.json', () => r);
      expect.soft(await page.evaluate(() => updateDdFromServer())).toBe(false);
    }
    expect(await stored(page, KEYS.ddTables)).toEqual(before);
    expect(page.dialogs.at(-1).message).toContain('העותק המקומי הקיים נשאר ללא שינוי');
  });
});

test.describe('סנכרון חודשי', () => {
  const old = o => shift({ date: '2026-12-15', ddType: 'DD', ddNumber: '10', start: '05:30', end: '13:30', ...o });
  const statuses = (page, rec = false) => page.evaluate(r => Object.fromEntries(analyzeMonthlyDdSync('2026-12', r).items.map(i => [i.sh.id, i.status])), rec);

  test('מזהה משמרות ששונו, זהות, חסרות ומתועדות', async ({ boot }) => {
    const page = await boot({ shifts: [old({ id: 'changed' }), old({ id: 'missing', date: '2026-12-14', ddNumber: '99' }), old({ id: 'recorded', date: '2026-12-16', trips: [trip({ startTime: '06:31', endTime: '07:39' })] })] });
    await page.evaluate(() => {
      const p = snapshotDdPlan('2026-12-17', 'DD', '10', 'red');
      shifts.push({ ...shifts[0], id: 'same', date: '2026-12-17', start: '06:00', end: '14:00', trips: p.trips, plannedEvents: p.plannedEvents, ddPlanSnapshot: p.ddPlanSnapshot });
    });
    const s = await statuses(page);
    expect(s).toMatchObject({ changed: 'changed', missing: 'missing' });
    expect(s.same).not.toBe('changed');
    expect(s.recorded).not.toBe('changed');
    expect((await statuses(page, true)).recorded).toBe('changed');
  });

  test('החלה מעדכנת שעות וסיבובים ושומרת הערות, בונוס ודוחות', async ({ boot }) => {
    const page = await boot({ shifts: [old({ id: 'a', notes: 'הערה', bonus: '30', reports: [{ id: 'r', type: 'אחר', tripId: 'gone' }] })] });
    await page.evaluate(() => { openDdSyncModal('2026-12'); applyMonthlyDdSync(); });
    const [sh] = await storedShifts(page);
    expect(sh).toMatchObject({ start: '06:00', end: '14:00', notes: 'הערה', bonus: '30', icsSeq: 1 });
    expect(sh.trips).toHaveLength(3);
    expect(sh.reports[0]).toMatchObject({ id: 'r', tripId: '' });
  });
});
