// באגים ידועים: חלונות, הודעות וביצועים (U1–U5, P1–P3), והצעת DD בייבוא מהסדרן (NEW1).
const { test, expect, KEYS } = require('../helpers/app');
const { shift } = require('../helpers/data');
const { knownBug } = require('../helpers/known-bug');

const hidden = (page, id) => page.evaluate(i => document.getElementById(i).classList.contains('hidden'), id);

test('U1: "חזור" מחליף מסך מתחת לעורך ה-DD הפתוח', async ({ boot }) => {
  const page = await boot();
  await page.evaluate(() => { showAppTab('shifts'); showAppTab('settings'); openDdEditor(); });
  await page.waitForTimeout(150);
  await page.evaluate(() => history.back()); await page.waitForTimeout(300);
  knownBug('U1', { observed: { editorOpen: !(await hidden(page, 'ddEditorModal')), tab: await page.evaluate(() => currentActiveTab) }, today: { editorOpen: true, tab: 'shifts' }, fixed: { editorOpen: false, tab: 'settings' } });
});

test('U2: סגירת חלון אחד משחררת את הגלילה כשחלון אחר פתוח', async ({ boot }) => {
  const page = await boot({ shifts: [shift()] });
  await page.evaluate(() => { openShiftModal(false); openDdSyncModal(); closeDdSyncModal(); });
  expect(await hidden(page, 'shiftModal')).toBe(false);
  knownBug('U2', { observed: await page.evaluate(() => document.body.classList.contains('modal-open')), today: false, fixed: true });
});

test('U3: העלאת תמונת רוסטר לא מציגה הנחיה', async ({ boot }) => {
  const page = await boot();
  await page.evaluate(async () => { openRosterImportModal(); await RosterImport.processRosterFile(new File(['x'], 'a.png', { type: 'image/png' })); });
  knownBug('U3', { observed: /התקבלה תמונה/.test(await page.innerText('#rosterImportModal')), today: false, fixed: true });
});

test('U4: הודעת סדרן מהלוח מופיעה גם מעל אשף ההתחלה', async ({ boot }) => {
  const page = await boot({ ls: { [KEYS.mode]: null }, init: [() => { window.__clip = 0; Object.defineProperty(navigator, 'clipboard', { value: { readText: async () => { window.__clip++; return ''; } } }); Object.defineProperty(navigator, 'permissions', { value: { query: async () => ({ state: 'granted' }) } }); }] });
  expect(await hidden(page, 'appModeOnboardingModal')).toBe(false);
  await page.clock.runFor(5000);
  const reads = await page.evaluate(async () => { window.__clip = 0; await DispatcherImport.checkClipboardForDispatcher('focus'); return window.__clip; });
  knownBug('U4', { observed: { clipboardRead: reads > 0 }, today: { clipboardRead: true }, fixed: { clipboardRead: false } });
});

test('U5: מקש Escape סוגר שני חלונות, ושינוי תאריך מריץ את רענון ה-DD פעמיים', async ({ boot }) => {
  const page = await boot();
  await page.evaluate(() => { openShiftModal(false); document.getElementById('ddUpdateModal').classList.remove('hidden'); });
  await page.keyboard.press('Escape');
  const shiftClosed = await hidden(page, 'shiftModal');
  const calls = await page.evaluate(() => { let n = 0; const real = refreshDdPresetOptions; window.refreshDdPresetOptions = function (...a) { n++; return real.apply(this, a); }; const d = document.getElementById('date'); d.value = '2026-12-15'; d.dispatchEvent(new Event('change')); return n; });
  knownBug('U5', { observed: { shiftClosed, calls }, today: { shiftClosed: true, calls: 2 }, fixed: { shiftClosed: false, calls: 1 } });
});

test('P1: רינדור 100 משמרות מחשב כל משמרת כ-7 פעמים', async ({ boot }) => {
  const list = Array.from({ length: 100 }, (_, i) => { const d = new Date(Date.UTC(2026, 11, 16) - i * 864e5 * 1.4); return shift({ id: 'p' + i, date: d.toISOString().slice(0, 10), start: ['06:00', '14:00', '22:00'][i % 3], end: ['15:00', '23:30', '07:00'][i % 3], notes: 'n' + i }); });
  const page = await boot({ shifts: list });
  const calls = await page.evaluate(() => { const real = calcShift; let n = 0; window.calcShift = s => { n++; return real(s); }; document.getElementById('shiftMonthFilter').value = ''; n = 0; renderShifts(); return n; });
  // סופרים קריאות ולא זמן, כדי שהתוצאה לא תהיה תלויה במחשב
  knownBug('P1', { observed: { perShift: calls > 500 ? 'מעל 5' : calls <= 200 ? 'עד 2' : calls / 100 }, today: { perShift: 'מעל 5' }, fixed: { perShift: 'עד 2' } });
});

test('NEW1: הצעת DD מתאים בייבוא מהסדרן', async ({ boot }) => {
  const page = await boot();
  const hint = text => page.evaluate(async t => {
    DispatcherImport.importSharedPayload({ text: t, sender: '', source: 'share' }); await new Promise(r => setTimeout(r, 50));
    return /DD10/.test(document.getElementById('dispatcherImportModal').innerText);
  }, text);
  const observed = { sunday: await hint('יום ראשון 20/12 06:00-14:00'), tuesday: await hint('יום שלישי 22/12 06:00-14:00') };
  knownBug('NEW1', { observed, today: { sunday: true, tuesday: false }, fixed: { sunday: true, tuesday: true } });
});

test('P2: מסך היום ממשיך להיבנות מחדש כשהאפליקציה ברקע', async ({ boot }) => {
  const page = await boot({ shifts: [shift({ date: '2026-12-16' })] });
  await page.evaluate(() => {
    showAppTab('todayDashboard');
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' }); Object.defineProperty(document, 'hidden', { get: () => true });
    window.__n = 0; const real = renderTodayDashboard; window.renderTodayDashboard = function (...a) { window.__n++; return real.apply(this, a); };
  });
  await page.clock.runFor(5 * 60000);
  const n = await page.evaluate(() => window.__n); // שני טיימרים חופפים, של 30 ושל 60 שניות
  knownBug('P2', { observed: { perMinute: n / 5 }, today: { perMinute: 3 }, fixed: { perMinute: 0 } });
});

test('P3: לוח החודש קורא את האירועים מהאחסון בכל תא', async ({ boot }) => {
  const page = await boot();
  const reads = await page.evaluate(k => { let n = 0; const real = Storage.prototype.getItem; Storage.prototype.getItem = function (x) { if (x === k) n++; return real.call(this, x); }; renderDashboardCalendar(); Storage.prototype.getItem = real; return n; }, KEYS.events);
  knownBug('P3', { observed: { manyReads: reads > 20 }, today: { manyReads: true }, fixed: { manyReads: false } });
});
