// באגים ידועים: Service Worker והתראות (W1–W5, N1–N2) והעותק הישן של האפליקציה (F1).
const { test, expect, KEYS, stored } = require('../helpers/app');
const { readApp } = require('../helpers/paths');
const { shift, leave, trip, days } = require('../helpers/data');
const { knownBug } = require('../helpers/known-bug');
const { fakePush, fakeNotifications } = require('../helpers/push');

const live = { clock: false, sw: true, settle: 1500 };
const ready = page => page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 50 && !navigator.serviceWorker.controller; i++) await new Promise(r => setTimeout(r, 100)); });
const tryFetch = (page, url) => page.evaluate(u => fetch(u).then(r => r.ok, () => false), url);

test.describe('Service Worker', () => {
  test('W1: כל פתיחה מוסיפה עותקים למטמון, והם לא עוזרים בלי רשת', async ({ boot }) => {
    const page = await boot(live); await ready(page); await page.waitForTimeout(500);
    const count = () => page.evaluate(async () => { let n = 0; for (const k of await caches.keys()) n += (await (await caches.open(k)).keys()).length; return n; });
    const before = await count();
    for (let i = 0; i < 3; i++) { await page.goto(page.url().split(/[?#]/)[0]); await page.waitForTimeout(700); }
    const grew = await count() - before;
    await page.context().setOffline(true);
    expect(await tryFetch(page, './dd.json')).toBe(true); // הקובץ עצמו שמור
    const observed = { grows: grew >= 3, ddOffline: await tryFetch(page, './dd.json?v=' + Date.now()), versionOffline: await tryFetch(page, './version.json?t=' + Date.now()) };
    knownBug('W1', { observed, today: { grows: true, ddOffline: false, versionOffline: false }, fixed: { grows: false, ddOffline: true, versionOffline: true } });
  });

  test('W2: ההתקנה הראשונה מרעננת את הדף', async ({ boot }) => {
    const page = await boot(live); await ready(page); await page.waitForTimeout(800);
    knownBug('W2', { observed: { reloaded: page.url().includes('updated=') }, today: { reloaded: true }, fixed: { reloaded: false } });
  });

  test('W3: קורא ה-PDF לא זמין בלי רשת', async ({ boot }) => {
    const page = await boot(live); await ready(page); await page.waitForTimeout(500);
    await page.context().setOffline(true);
    const observed = [await tryFetch(page, './js/vendor/pdf.min.js'), await tryFetch(page, './js/vendor/pdf.worker.min.js')];
    knownBug('W3', { observed, today: [false, false], fixed: [true, true] });
  });

  test('W4: תקלה זמנית בשרת מפילה את האפליקציה אף שיש עותק שמור', async ({ boot, server }) => {
    const page = await boot(live); await ready(page);
    server.override('/js/app.js', () => ({ status: 503, body: 'down', type: 'text/plain' }));
    await page.reload(); await page.waitForTimeout(600);
    const works = await page.evaluate(() => typeof calcShift === 'function');
    server.reset();
    knownBug('W4', { observed: { works }, today: { works: false }, fixed: { works: true } });
  });
});

test.describe('תזכורות', () => {
  const start = async (boot, o) => {
    const push = fakePush();
    const page = await boot({ init: [fakeNotifications], routes: push.routes, ...o, ls: { [KEYS.pushDevice]: push.device } });
    await page.clock.runFor(1600); await page.waitForTimeout(o.wait || 400);
    return { page, push };
  };
  const on = { notificationPreferences: { shift: { enabled: true, leadMinutes: 60 } } };

  test('N1: כשהתזכורות כבויות נשלחת בקשת ביטול לכל משמרת בכל פתיחה', async ({ boot }) => {
    const { push } = await start(boot, { shifts: days('2026-10-01', 61), wait: 2500 });
    knownBug('N1', { observed: push.names().filter(n => n === 'cancelReminder').length, today: 63, fixed: 0 });
  });

  test('N2: התזכורת נשארת אחרי המרת משמרת למחלה', async ({ boot }) => {
    const { page, push } = await start(boot, { shifts: [shift({ id: 'f', date: '2026-12-20' })], settings: on });
    expect(push.take().filter(p => p.name === 'createReminder')).toHaveLength(1);
    await page.evaluate(() => { Object.assign(shifts[0], { dayType: 'sick', start: '', end: '' }); localStorage.setItem(KEY_SHIFTS, JSON.stringify(shifts)); dispatchEvent(new CustomEvent('salary-shift-changed', { detail: { action: 'upsert', shiftId: 'f' } })); });
    await page.waitForTimeout(300);
    knownBug('N2', { observed: push.names(), today: [], fixed: ['cancelReminder'] });
  });

  test('N2: משמרת שיובאה מהסדרן לא מקבלת תזכורת עד הפתיחה הבאה', async ({ boot }) => {
    const { page, push } = await start(boot, { shifts: [], settings: on });
    push.take();
    await page.evaluate(() => { applyDispatcherShifts([{ date: '2026-12-21', start: '06:00', end: '14:00', dayType: 'regular' }]); });
    await page.waitForTimeout(300);
    knownBug('N2', { observed: push.names(), today: [], fixed: ['createReminder'] });
  });
});

test('F1: הדף הישן index-2.html עדיין פעיל על אותם נתונים ופוגע בהם', async ({ boot }) => {
  const page = await boot({ ...live, path: '/index-2.html', shifts: [leave('sick', '2026-12-15', 50, { id: 'k' })], settings: { baseRate: '60' } });
  await page.evaluate(() => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  await page.reload(); await page.waitForTimeout(1200);
  const observed = {
    path: new URL(page.url()).pathname,
    swKept: await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length > 0),
    sickPayBroken: await page.evaluate(() => Number.isNaN(calcShift(shifts[0]).pay)),
  };
  await page.evaluate(() => document.getElementById('saveSettings').click()); await page.waitForTimeout(300);
  observed.nightPctZeroed = Number((await stored(page, KEYS.settings)).nightPct) === 0;
  knownBug('F1', { observed, today: { path: '/index-2.html', swKept: false, sickPayBroken: true, nightPctZeroed: true }, fixed: { path: '/index.html', swKept: true, sickPayBroken: false, nightPctZeroed: false } });
});
