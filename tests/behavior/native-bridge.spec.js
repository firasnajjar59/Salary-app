// החוזה בין האפליקציה לגרסת האנדרואיד. הצד הנייטיבי מדומה, וקוד ה-Java נקרא לקריאה בלבד כדי לאמת שמות.
const { test, expect, storedShifts } = require('../helpers/app');
const { readApp, readJava, hasNative } = require('../helpers/paths');
const { shift, leave, trip, days } = require('../helpers/data');
const { fakeNative } = require('../helpers/native');

const T = (o = {}) => trip({ id: 't1', source: 'dd', plannedStart: '10:30', plannedEnd: '11:38', plannedRb: 'RB10', ...o });
const today = (trips = [T()], o = {}) => shift({ id: 'sh', date: '2026-12-16', start: '06:00', end: '15:00', ddType: 'DD', ddNumber: '10', trips, ...o });
const boot1 = async (boot, o = {}, replies) => { const page = await boot({ shifts: [today()], ...o, init: [fakeNative(replies), ...(o.init || [])] }); await page.clock.runFor(700); await page.waitForTimeout(150); return page; };
const last = (page, n) => page.evaluate(x => window.__native.last(x), n);
const count = (page, n) => page.evaluate(x => window.__native.count(x), n);
const epoch = s => Date.parse(s + ':00+02:00');

test.describe('עלייה בתוך האפליקציה הנייטיבית', () => {
  test('מאשרת את גרסת ה-OTA, מסנכרנת וידג׳טים ולא בודקת עדכוני רשת רגילים', async ({ boot }) => {
    const page = await boot1(boot);
    expect(await page.evaluate(() => document.documentElement.classList.contains('is-native-android'))).toBe(true);
    for (const n of ['confirmWebOtaBoot', 'syncLiveState', 'syncAlarms', 'consumeWidgetMutations', 'consumePendingAction', 'consumePendingShare'])
      expect.soft(await count(page, n), n).toBeGreaterThan(0);
    expect(await page.evaluate(() => checkRemoteVersion())).toBeNull();
    expect(page.errors).toEqual([]);
  });

  test('שינוי משמרות מסונכרן לווידג׳ט אוטומטית', async ({ boot }) => {
    const page = await boot1(boot);
    await page.evaluate(() => { window.__native.calls.length = 0; shifts = []; localStorage.setItem(KEY_SHIFTS, '[]'); });
    await page.clock.runFor(100); await page.waitForTimeout(50);
    expect(await last(page, 'syncLiveState')).toMatchObject({ hasShift: false, shiftLabel: 'אין משמרת היום' });
  });

  test('בדפדפן רגיל הגשר כבוי ולא עושה דבר', async ({ boot }) => {
    const page = await boot();
    expect(await page.evaluate(async () => [SalaryNativeBridge.isNative(), SalaryNativeBridge.syncAll(true), SalaryNativeBridge.haptic('tap'), await SalaryNativeBridge.checkWebOtaUpdate(1)])).toEqual([false, false, false, null]);
  });
});

test.describe('הנתונים שהווידג׳טים קוראים', () => {
  test('תמונת מצב: משמרת היום, הסיבוב הבא וזמנים', async ({ boot }) => {
    const page = await boot1(boot, { shifts: [today([T({ id: 'done', plannedStart: '06:30', plannedEnd: '07:38', startTime: '06:30', endTime: '07:38' }), T(), T({ id: 't2', plannedStart: '12:30', plannedEnd: '13:38' })]), shift({ id: 'nx', date: '2026-12-17', ddType: 'DD', ddNumber: '11', start: '14:00', end: '22:30' })] });
    const s = await last(page, 'syncLiveState');
    expect(s).toMatchObject({ hasShift: true, shiftLiveNow: true, shiftId: 'sh', shiftDate: '2026-12-16', lineLabel: 'אדום', extraLoopType: 'none', nightLineType: 'none', activeTrip: null, completedTrips: 1, totalTrips: 3, activeTripNotifEnabled: true });
    expect(s.shiftLabel).toContain('DD10');
    expect(s.nextTrip).toEqual({ id: 't1', plannedStart: '10:30', plannedEnd: '11:38', plannedStartEpochMs: epoch('2026-12-16T10:30'), plannedEndEpochMs: epoch('2026-12-16T11:38'), startPoint: 'תחנה א', endPoint: 'תחנה ב', route: 'תחנה א ← תחנה ב', rb: 'RB10', trainNumber: '', isEmpty: false });
    expect(s.upcomingTrips.map(t => t.id)).toEqual(['t1', 't2']);
    expect(s.tileStats).toMatchObject({ monthlyTitle: 'שכר מצטבר החודש', nextShiftDd: 'DD 11', nextShiftSub: 'מחר · קו אדום' });
  });

  test('סיבוב פעיל וזמן אחרי חצות', async ({ boot }) => {
    const page = await boot1(boot, { now: '2026-12-17T00:30:00+02:00', shifts: [today([T({ plannedStart: '00:20', plannedEnd: '01:28', startTime: '00:21', active: true })], { start: '22:00', end: '06:30' })] });
    const s = await last(page, 'syncLiveState');
    expect(s.activeTrip).toMatchObject({ id: 't1', startTime: '00:21', startEpochMs: epoch('2026-12-17T00:21'), plannedEndEpochMs: epoch('2026-12-17T01:28') });
  });

  test('כל שדה שקוד ה-Java קורא אכן נשלח', async ({ boot }) => {
    test.skip(!hasNative(), 'מאגר Salary-app-native לא נמצא ליד המאגר הזה (NATIVE_DIR)');
    const page = await boot1(boot, { shifts: [today([T({ id: 'a', startTime: '09:30', active: true }), T()])] });
    const s = await last(page, 'syncLiveState');
    const sent = new Set([...Object.keys(s), ...Object.keys(s.tileStats), ...Object.keys(s.activeTrip), ...Object.keys(s.nextTrip)]);
    const read = new Set(['LiveShiftWidgetProvider.java', 'MahberetTileWidgetProvider.java'].flatMap(f => [...readJava(f).matchAll(/\bopt(?:String|Int|Long|Boolean|JSONObject|JSONArray)\("(\w+)"/g)].map(m => m[1])));
    expect(read.size).toBeGreaterThan(15);
    expect([...read].filter(k => !sent.has(k))).toEqual([]);
  });

  test('כל מתודה שהאפליקציה קוראת קיימת בתוסף ה-Java', () => {
    test.skip(!hasNative(), 'מאגר Salary-app-native לא נמצא');
    const js = readApp('js/native-bridge.js'), java = readJava('SalaryNativePlugin.java');
    const used = new Set([...js.matchAll(/\bplugin\.(\w+)\(/g)].map(m => m[1]).filter(n => n !== 'addListener'));
    const exposed = new Set([...java.matchAll(/@PluginMethod[^\n]*\s+public void (\w+)\(/g)].map(m => m[1]));
    expect(used.size).toBeGreaterThan(20);
    expect([...used].filter(n => !exposed.has(n) && n !== 'requestPermissions')).toEqual([]);
  });

  test('כל אירוע שהאפליקציה מאזינה לו נשלח מה-Java', () => {
    test.skip(!hasNative(), 'מאגר Salary-app-native לא נמצא');
    const heard = [...readApp('js/native-bridge.js').matchAll(/plugin\.addListener\('(\w+)'/g)].map(m => m[1]);
    const java = ['SalaryNativePlugin.java', 'MainActivity.java'].map(readJava).join('\n');
    expect(heard.length).toBeGreaterThan(5);
    expect(heard.filter(n => !java.includes(`"${n}"`))).toEqual([]);
  });
});

test.describe('פעולות שנעשו בווידג׳ט', () => {
  const apply = (page, list) => page.evaluate(l => applyNativeWidgetMutations(l), list);

  test('פעולות שהצטברו כשהאפליקציה סגורה מוחלות בעלייה', async ({ boot }) => {
    const page = await boot1(boot, {}, { consumeWidgetMutations: { mutations: [{ type: 'start-trip', shiftId: 'sh', tripId: 't1', timeHm: '09:40' }, { type: 'set-trip-meta', shiftId: 'sh', tripId: 't1', trainNumber: ' 17 ', rb: 'RB5' }] } });
    expect((await storedShifts(page))[0].trips[0]).toMatchObject({ startTime: '09:40', active: true, trainNumber: '17', rb: 'RB5' });
  });

  test('התחלה, סיום, תוספת סיבוב וקו לילה', async ({ boot }) => {
    const page = await boot1(boot, { shifts: [today([T(), T({ id: 't2', plannedStart: '12:30', plannedEnd: '13:38' })])] });
    await apply(page, [{ type: 'start-trip', shiftId: 'sh', tripId: 't1', timeHm: '10:30' }, { type: 'start-trip', shiftId: 'sh', tripId: 't2', timeHm: '11:45' }]);
    let [s] = await storedShifts(page);
    expect(s.trips.map(t => [t.startTime, t.endTime, t.active])).toEqual([['10:30', '11:45', false], ['11:45', '', true]]); // סיבוב קודם נסגר לבד
    await apply(page, [{ type: 'finish-trip', shiftId: 'sh', tripId: 't2', timeHm: '13:50' }, { type: 'set-extra-loop', shiftId: 'sh', value: 'half' }, { type: 'set-night-line', shiftId: 'sh', value: 'to3' }]);
    [s] = await storedShifts(page);
    expect(s.trips[1]).toMatchObject({ endTime: '13:50', active: false, varianceMinutes: 12 });
    expect([s.extraLoopType, s.nightLineType]).toEqual(['half', 'to3']);
  });

  test('פעולה למשמרת שנמחקה, להיעדרות או מסוג לא מוכר לא משנה דבר', async ({ boot }) => {
    const page = await boot1(boot, { shifts: [leave('sick', '2026-12-16', 50, { id: 'sk' })] });
    const before = await storedShifts(page);
    expect(await apply(page, [{ type: 'start-trip', shiftId: 'gone', tripId: 'x' }, { type: 'set-extra-loop', shiftId: 'sk', value: 'full' }, { type: 'future-thing', shiftId: 'sk' }, null])).toBe(false);
    expect(await storedShifts(page)).toEqual(before);
  });

  test('כל סוגי הפעולות שה-Java שולח מטופלים', () => {
    test.skip(!hasNative(), 'מאגר Salary-app-native לא נמצא');
    const store = readJava('SalaryStateStore.java'), app = readApp('js/app.js');
    const sent = [...store.matchAll(/put\("type",([^;]+)\);/g)].flatMap(m => [...m[1].matchAll(/"([\w-]+)"/g)].map(x => x[1]));
    expect(sent.length).toBeGreaterThanOrEqual(6);
    const body = app.slice(app.indexOf('function applyNativeWidgetMutations'), app.indexOf('window.applyNativeWidgetMutations='));
    expect(sent.filter(t => !body.includes(`'${t}'`))).toEqual([]);
  });
});

test.describe('תזכורות במכשיר', () => {
  test('תזכורת משמרת עד 14 יום ותזכורת סיבוב עד 48 שעות; היעדרות מדולגת', async ({ boot }) => {
    const page = await boot1(boot, {
      settings: { notificationPreferences: { shift: { enabled: true, leadMinutes: 90 } } },
      shifts: [today(), shift({ id: 'tm', date: '2026-12-17', trips: [T({ id: 'tt', plannedStart: '07:00' })] }), shift({ id: 'wk', date: '2026-12-25', trips: [T({ id: 'far', plannedStart: '07:00' })] }), shift({ id: 'too-far', date: '2027-01-05' }), leave('vacation', '2026-12-20', 100, { id: 'vac', start: '06:00' })],
    });
    const { alarms } = await last(page, 'syncAlarms');
    expect(alarms.map(a => [a.id, a.fireAtMs])).toEqual([['trip_sh_t1', epoch('2026-12-16T10:20')], ['shift_tm', epoch('2026-12-17T04:30')], ['trip_tm_tt', epoch('2026-12-17T06:50')], ['shift_wk', epoch('2026-12-25T04:30')]]);
    expect(alarms[1]).toMatchObject({ kind: 'pre-shift', shiftId: 'tm', tripId: '', title: 'תזכורת למשמרת' });
  });

  test('לא יותר מ-60 תזכורות, וכל שדה שה-Java קורא נשלח', async ({ boot }) => {
    const many = Array.from({ length: 70 }, (_, i) => T({ id: 'm' + i, plannedStart: `${String(11 + Math.floor(i / 20)).padStart(2, '0')}:${String(i % 20 + 10).padStart(2, '0')}` }));
    const page = await boot1(boot, { shifts: [today(many)] });
    const { alarms } = await last(page, 'syncAlarms');
    expect(alarms).toHaveLength(60);
    if (hasNative()) {
      const read = new Set([...readJava('TripAlarmReceiver.java').matchAll(/\bopt(?:String|Int|Long)\("(\w+)"/g)].map(m => m[1]));
      expect([...read].filter(k => k !== 'activeTrip' && !(k in alarms[0]))).toEqual([]);
    }
  });
});

test.describe('פעולות מהמערכת', () => {
  const fire = (page, n, p) => page.evaluate(([a, b]) => window.__native.listeners[a](b), [n, p]);

  test('התחלת סיבוב מהתראה, וכפילות תוך 2.5 שניות לא מבוצעת פעמיים', async ({ boot }) => {
    const page = await boot1(boot);
    await fire(page, 'nativeAction', { action: 'start-trip', shiftId: 'sh', tripId: 't1' });
    await fire(page, 'nativeAction', { action: 'start-trip', shiftId: 'sh', tripId: 't1' });
    expect((await storedShifts(page))[0].trips[0]).toMatchObject({ startTime: '10:00', active: true });
    expect(page.dialogs).toEqual([]);
  });

  test('כפתור חזרה סוגר חלון פתוח לפני ניווט', async ({ boot }) => {
    const page = await boot1(boot);
    await page.evaluate(() => openShiftModal(false));
    await fire(page, 'App.backButton', { canGoBack: false });
    await expect(page.locator('#shiftModal')).toBeHidden();
  });

  test('קובץ ששותף והודעת סדרן מההתראות מגיעים לאפליקציה', async ({ boot }) => {
    const page = await boot1(boot, { init: [() => { window.__picked = []; document.addEventListener('DOMContentLoaded', () => { window.openShareDestinationPicker = p => window.__picked.push([p.name, p.text]); }); }] },
      { consumePendingShare: { hasShare: true, base64: Buffer.from('{}').toString('base64'), name: 'r.json', mimeType: 'application/json' } });
    expect(await page.evaluate(() => window.__picked)).toEqual([['r.json', '']]);
  });

  test('ייצוא ליומן עובר דרך שמירת הקובץ של אנדרואיד', async ({ boot }) => {
    const page = await boot1(boot);
    await page.evaluate(() => exportSingleShiftToIcs('sh'));
    expect(await last(page, 'saveAndShareFile')).toMatchObject({ filename: 'shift-2026-12-16-DD10.ics', mimeType: 'text/calendar', share: true, saveToDownloads: true, content: expect.stringContaining('UID:shift-sh@salary-app.local') });
  });
});

test.describe('נעילה ביומטרית', () => {
  const locked = { ls: { 'salaryApp.biometricLock.v1': { enabled: true, credentialId: 'native' } } };
  test('המסך ננעל בעלייה ונפתח אחרי אימות', async ({ boot }) => {
    const page = await boot1(boot, locked, { biometricAuthenticate: { ok: false } });
    await expect(page.locator('#appLockOverlay')).toBeVisible();
    await page.evaluate(() => { window.__native.reply.biometricAuthenticate = { ok: true }; document.querySelector('#appLockOverlay button').click(); });
    await expect(page.locator('#appLockOverlay')).toBeHidden();
  });
});
