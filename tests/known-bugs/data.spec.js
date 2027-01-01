// באגים ידועים: שמירת נתונים, גיבוי ואיפוס (D1–D12 בדוח הביקורת).
const { test, expect, KEYS, stored, storedShifts, set, recordEvents, events } = require('../helpers/app');
const { shift, trip, days, DD_TABLES } = require('../helpers/data');
const { knownBug, FIXED } = require('../helpers/known-bug');
const { fakeDrive } = require('../helpers/drive');

const add = (page, date) => page.evaluate(d => { applyDispatcherShifts([{ date: d, start: '06:00', end: '14:00', dayType: 'regular' }]); }, date);

test('D1: קובץ משמרות פגום נמחק בשקט בשמירה הבאה', async ({ boot }) => {
  const broken = JSON.stringify(days('2026-10-01', 50)).slice(0, -5);
  const page = await boot({ ls: { [KEYS.shifts]: broken } });
  expect(page.errors).toEqual([]);
  await add(page, '2026-12-30');
  const kept = await page.evaluate(b => Object.values(localStorage).includes(b), broken);
  knownBug('D1', { observed: { originalKept: kept }, today: { originalKept: false }, fixed: { originalKept: true } });
  // היום: נשארת רק המשמרת שנוספה
  if (!kept) expect(await storedShifts(page)).toHaveLength(1);
});

test('D2: אחרי איפוס מלא, גיבוי אוטומטי דורס בענן 300 משמרות במשמרת אחת', async ({ boot }) => {
  const drive = fakeDrive();
  const page = await boot({ shifts: Array.from({ length: 300 }, (_, i) => shift({ id: 'q' + i, date: `2026-0${1 + i % 9}-${String(1 + i % 28).padStart(2, '0')}`, notes: 'n' + i })), ls: { [KEYS.drive]: { connected: true, autoBackup: true } }, routes: drive.routes });
  await drive.signIn(page);
  await page.evaluate(() => backupToDrive(true));
  expect(drive.uploads.at(-1).data.shifts).toHaveLength(300);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => resetAllAppData())]);
  await page.waitForTimeout(400); await page.clock.runFor(60000); await drive.signIn(page);
  page.dialogs.length = 0;
  await add(page, '2026-12-30');
  await page.evaluate(() => backupToDrive(true));
  knownBug('D2', { observed: { inCloud: drive.file.data.shifts.length }, today: { inCloud: 1 }, fixed: { inCloud: 300 } });
  expect(page.dialogs).toEqual([]);
});

test('D3: משמרת "כפולה" עם דוח וסיבוב נמחקת בטעינה', async ({ boot }) => {
  const same = { date: '2026-12-15' };
  const page = await boot({ shifts: [shift({ id: 'a', ...same }), shift({ id: 'b', ...same, trips: [trip({ id: 't', startTime: '07:00', endTime: '08:00' })], reports: [{ id: 'r', type: 'אחר', text: 'תיעוד' }] })] });
  await page.reload(); await page.waitForTimeout(300);
  const reports = (await storedShifts(page)).flatMap(s => s.reports);
  knownBug('D3', { observed: { reports: reports.length }, today: { reports: 0 }, fixed: { reports: 1 } });
});

test('D4: כשהאחסון מלא המשמרת לא נשמרת ואין הודעה', async ({ boot }) => {
  const page = await boot({ shifts: days('2026-12-01', 3) });
  await page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === KEY_SHIFTS) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
  await page.evaluate(() => { try { applyDispatcherShifts([{ date: '2026-12-30', start: '06:00', end: '14:00', dayType: 'regular' }]); } catch { /* היום החריגה עולה עד לכאן */ } });
  expect(await storedShifts(page)).toHaveLength(3);
  const inMemory = await page.evaluate(() => shifts.map(s => s.date));
  expect(inMemory).toEqual(expect.arrayContaining(days('2026-12-01', 3).map(s => s.date))); // המשמרות הקיימות לא נפגעות
  knownBug('D4', { observed: { userTold: page.dialogs.length > 0 }, today: { userTold: false }, fixed: { userTold: true } });
  // היום המשמרת שלא נשמרה נשארת בזיכרון. תיקון תקין יכול להשאיר אותה (לניסיון חוזר) או לבטל אותה.
  if (FIXED.has('D4')) expect([3, 4]).toContain(inMemory.length);
  else expect(inMemory).toHaveLength(4);
});

test.describe('D5: שחזור גיבוי', () => {
  const restore = async (page, edit) => {
    await page.evaluate(src => {
      const p = buildBackupPayload(); new Function('p', src)(p);
      window.__file = new File([JSON.stringify(p)], 'b.json', { type: 'application/json' });
    }, edit);
    const reload = page.waitForEvent('load', { timeout: 2500 }).catch(() => {});
    await page.evaluate(() => { restoreBackupFromFile(window.__file); }); await reload; await page.waitForTimeout(300);
  };

  test('משמרת בלי שעות בקובץ עוברת אימות ומשביתה את המסכים', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'mine' })] });
    await restore(page, "p.data.shifts = [{ id: 'ok', date: '2026-12-15', start: '06:00', end: '14:00' }, { foo: 1 }]");
    const observed = { mineKept: (await storedShifts(page))[0].id === 'mine', appWorks: await page.evaluate(() => typeof document.getElementById('addShift').onclick === 'function') && !page.errors.length };
    knownBug('D5', { observed, today: { mineKept: false, appWorks: false }, fixed: { mineKept: true, appWorks: true } });
  });

  test('כישלון באמצע השחזור משאיר משמרות מהגיבוי עם הגדרות ישנות', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'mine' })], settings: { baseRate: '60' } });
    await page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === KEY_SETTINGS) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
    await restore(page, "p.data.shifts[0].id = 'cloud'; p.data.settings.baseRate = '99'");
    expect(page.dialogs.at(-1).message).toContain(FIXED.has('D5') ? 'כל הנתונים הוחזרו למצבם הקודם' : 'לא ניתן לקרוא את קובץ הגיבוי');
    const state = [(await storedShifts(page))[0].id, (await stored(page, KEYS.settings)).baseRate];
    knownBug('D5', { observed: state, today: ['cloud', '60'], fixed: ['mine', '60'] });
  });
});

test.describe('D6: רשומה פגומה אחת', () => {
  const lock = { [KEYS.lock]: { enabled: true, credentialId: 'AAAA' } };
  const bad = () => { const s = shift({ id: 'bad', date: '2026-12-14' }); delete s.start; return s; };

  test('משמרת בלי שעת התחלה: הרשימה ריקה', async ({ boot }) => {
    const ok = await boot({ shifts: [shift({ id: 'ok' })], ls: lock });
    await expect(ok.locator('#appLockOverlay')).toBeVisible(); // בלי הרשומה הפגומה הנעילה עובדת
    const page = await boot({ shifts: [shift({ id: 'ok' }), bad()], ls: lock });
    // locked: עד X4 הנעילה לא עלתה כלל במצב הזה. עכשיו היא קודמת לרינדור
    const r = await page.evaluate(() => ({ locked: !document.getElementById('appLockOverlay').classList.contains('hidden'), listed: document.getElementById('shifts').innerHTML.includes("'ok'") }));
    knownBug('D6', { observed: r, today: { locked: true, listed: false }, fixed: { locked: true, listed: true } });
  });

  test('רשומה ריקה (null): כפתור השמירה לא מחובר', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'ok' }), null] });
    knownBug('D6', { observed: await page.evaluate(() => typeof document.getElementById('addShift').onclick), today: 'object', fixed: 'function' });
  });
});

test('D7: לשונית אחת מוחקת משמרת שנוספה בלשונית אחרת', async ({ boot }) => {
  const a = await boot({ shifts: [shift({ id: 'base' })] });
  const b = await a.openAnother();
  await add(a, '2026-12-28'); await add(b, '2026-12-29');
  knownBug('D7', { observed: (await storedShifts(b)).map(s => s.date).sort(), today: ['2026-12-15', '2026-12-29'], fixed: ['2026-12-15', '2026-12-28', '2026-12-29'] });
});

test('D8: עריכה קבוצתית של DD מוחקת סיבוב מתועד בלי אזהרה', async ({ boot }) => {
  const page = await boot({ shifts: [shift({ id: 'm', start: '06:00', end: '14:00', ddType: 'DD', ddNumber: '10', trips: [trip({ id: 't1', source: 'dd', plannedStart: '06:30', plannedEnd: '07:38', startTime: '06:31', endTime: '07:40', rb: 'RB9', trainNumber: '12' })], reports: [{ id: 'r', type: 'אחר', text: 'x', tripId: 't1' }] })] });
  await page.evaluate(() => {
    selectedShiftIds.clear(); selectedShiftIds.add('m'); openBulkEditModal();
    const dd = document.querySelector('#bulkEditList .be-dd'); dd.value = 'DD11';
    dd.dispatchEvent(new Event('change', { bubbles: true })); saveBulkEditPerShift();
  });
  const [s] = await storedShifts(page);
  expect(s.ddNumber).toBe('11');
  const observed = { recordedKept: s.trips.some(t => t.startTime === '06:31'), warned: page.dialogs.some(d => d.type === 'confirm'), brokenReportLink: !!s.reports[0].tripId && !s.trips.some(t => t.id === s.reports[0].tripId) };
  knownBug('D8', { observed: observed.recordedKept || observed.warned ? 'מוגן' : observed, today: { recordedKept: false, warned: false, brokenReportLink: true }, fixed: 'מוגן' });
});

test('D9: סנכרון DD חודשי מציע לדרוס שעת סיום שתוקנה ביד', async ({ boot }) => {
  const page = await boot();
  const item = await page.evaluate(() => {
    const p = snapshotDdPlan('2026-12-15', 'DD', '10', 'red');
    shifts = [{ id: 'n', date: '2026-12-15', start: '06:00', end: '23:45', dayType: 'auto', ddType: 'DD', ddNumber: '10', line: 'red', trips: p.trips, plannedEvents: p.plannedEvents, ddPlanSnapshot: p.ddPlanSnapshot, reports: [], approvals: [], notes: 'נשארתי' }];
    const i = analyzeMonthlyDdSync('2026-12', false).items[0]; return { status: i.status, recorded: !!i.recorded };
  });
  knownBug('D9', { observed: item, today: { status: 'changed', recorded: false } });
});

test('D10: איפוס "הגדרות מראה" מוחק יתרות חופשה ומחלה ויעד נטו', async ({ boot }) => {
  const page = await boot({ ls: { [KEYS.leave]: { sickOpening: 40, vacationOpening: 12, asOfDate: '2026-01-01' }, [KEYS.goal]: '9000' } });
  await page.evaluate(() => resetAppSettingsOnly());
  expect(page.dialogs[0].message).not.toMatch(/יתר|יעד/); // ההודעה לא מזכירה אותם
  knownBug('D10', { observed: { leave: !!(await stored(page, KEYS.leave)), goal: !!(await stored(page, KEYS.goal)) }, today: { leave: false, goal: false }, fixed: { leave: true, goal: true } });
});

test.describe('D11: איפוס לא מלא', () => {
  test('איפוס מלא משאיר חיבור לגיבוי ונתוני עזר', async ({ boot }) => {
    const left = { [KEYS.drive]: { connected: true, autoBackup: true }, [KEYS.pushSync]: { a: '1' }, [KEYS.seen]: { a: 1 }, [KEYS.clipboard]: '1', [KEYS.viewMode]: 'table' };
    const page = await boot({ shifts: [shift()], ls: left });
    await Promise.all([page.waitForEvent('load'), page.evaluate(() => resetAllAppData())]);
    await page.waitForTimeout(300);
    const now = await page.evaluate(ks => ks.filter(k => localStorage.getItem(k) !== null), Object.keys(left));
    knownBug('D11', { observed: now.sort(), today: Object.keys(left).sort(), fixed: [] });
  });

  test('מחיקת כל המשמרות לא מבטלת את התזכורות שלהן', async ({ boot }) => {
    const page = await boot({ shifts: [shift({ id: 'a', date: '2026-12-20' }), shift({ id: 'b', date: '2026-12-21' })] });
    await recordEvents(page);
    await page.evaluate(() => resetShiftsOnly());
    knownBug('D11', { observed: (await events(page)).map(e => e.shiftId).sort(), today: [], fixed: ['a', 'b'] });
  });
});

test('D12: שמירת סוגי דוחות מסתירה את האזהרה על הגדרות שלא נשמרו', async ({ boot }) => {
  const page = await boot();
  await page.evaluate(() => showAppTab('settings'));
  const dirty = () => page.evaluate(() => !!settingsDirty);
  await set(page, { baseRate: '61' });
  expect(await dirty()).toBe(true);
  await page.evaluate(() => saveReportTypes(['אחר']));
  expect((await stored(page, KEYS.settings)).baseRate).not.toBe('61'); // התעריף עדיין לא נשמר
  knownBug('D12', { observed: await dirty(), today: false, fixed: true });
});
