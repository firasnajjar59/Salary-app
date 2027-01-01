// Service Worker אמיתי מול שרת מקומי: התקנה, עבודה בלי רשת, עדכון גרסה ושיתוף קבצים.
const { test, expect, storedShifts } = require('../helpers/app');
const { readApp } = require('../helpers/paths');
const { shift } = require('../helpers/data');

const CACHE = /CACHE_NAME = '([^']+)'/.exec(readApp('sw.js'))[1];
const live = { clock: false, sw: true, settle: 1500 };
const ready = page => page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 50 && !navigator.serviceWorker.controller; i++) await new Promise(r => setTimeout(r, 100)); return !!navigator.serviceWorker.controller; });
const cached = (page, name) => page.evaluate(async n => (await (await caches.open(n)).keys()).map(r => new URL(r.url).pathname + new URL(r.url).search), name);

test.afterEach(({ server }) => server.reset());

test.describe('התקנה ועבודה בלי רשת', () => {
  test('כל קובצי האפליקציה נשמרים במטמון של הגרסה', async ({ boot }) => {
    const page = await boot(live);
    expect(await ready(page)).toBe(true);
    const listed = [...readApp('sw.js').split('const APP_FILES = [')[1].split('];')[0].matchAll(/'\.\/([^']*)'/g)].map(m => '/' + m[1]);
    expect(listed.length).toBeGreaterThan(10);
    expect(await cached(page, CACHE)).toEqual(expect.arrayContaining(listed));
  });

  test('בלי רשת האפליקציה נטענת, הנתונים קיימים והחישוב עובד', async ({ boot }) => {
    const page = await boot({ ...live, shifts: [shift({ id: 'a' })] });
    await ready(page);
    const context = page.context();
    const pay = await page.evaluate(() => calcShift(shifts[0]).pay);
    await context.setOffline(true);
    expect(await page.evaluate(() => fetch('./no-such-file?x=' + Math.random()).then(r => r.type === 'error' ? 'error' : 'ok', () => 'error'))).toBe('error');
    await page.reload(); await page.waitForTimeout(800);
    expect(await page.evaluate(() => [shifts.length, calcShift(shifts[0]).pay])).toEqual([1, pay]);
    await context.setOffline(false);
  });

  test('כשיש רשת נטענת הגרסה העדכנית ולא העותק מהמטמון', async ({ boot, server }) => {
    const page = await boot(live); await ready(page);
    server.override('/js/app.js', () => ({ status: 200, body: readApp('js/app.js') + '\nwindow.__fresh=1;', type: 'text/javascript' }));
    await page.reload(); await page.waitForTimeout(500);
    expect(await page.evaluate(() => window.__fresh)).toBe(1);
  });
});

test.describe('עדכון גרסה', () => {
  test('גרסה חדשה בשרת מציגה באנר, והעדכון מחליף מטמון בלי לגעת בנתונים', async ({ boot, server }) => {
    const page = await boot({ ...live, shifts: [shift({ id: 'keep' })] }); await ready(page);
    await expect(page.locator('#updateBanner')).toBeHidden();
    await page.evaluate(async () => { await caches.open('notebook-v0.0.1'); await caches.open('salary-shared-roster-v1'); });
    server.override('/version.json', () => ({ status: 200, body: JSON.stringify({ version: 9999, displayVersion: '9.9.9', otaFiles: [] }), type: 'application/json' }));
    server.override('/sw.js', () => ({ status: 200, type: 'text/javascript', body: readApp('sw.js').replace(/https:\/\/www\.gstatic\.com\/[^"]+/g, '/__firebase_stub.js').replace(CACHE, 'notebook-v9.9.9') }));
    await page.reload(); await page.waitForTimeout(1500);
    await expect(page.locator('#updateBanner')).toBeVisible();
    await expect(page.locator('#updateBannerTitle')).toHaveText('גרסה 9.9.9 זמינה');
    await page.locator('#applyUpdate').click();
    await expect.poll(() => page.evaluate(async () => (await caches.keys()).sort()).catch(() => null), { timeout: 15000 }).toEqual(['notebook-v9.9.9', 'salary-shared-roster-v1']);
    await page.waitForLoadState(); await page.waitForTimeout(500);
    expect((await storedShifts(page)).map(s => s.id)).toEqual(['keep']);
  });

  test('אותה גרסה או ישנה יותר לא מציגה באנר', async ({ boot, server }) => {
    server.override('/version.json', () => ({ status: 200, body: '{"version":1,"displayVersion":"0.1"}', type: 'application/json' }));
    const page = await boot(live);
    await expect(page.locator('#updateBanner')).toBeHidden();
  });
});

test.describe('שיתוף קובץ אל האפליקציה', () => {
  test('קובץ ששותף מגיע לבחירת היעד ונמחק מהמטמון אחרי הקליטה', async ({ boot }) => {
    const page = await boot(live); await ready(page);
    await Promise.all([page.waitForURL(u => !u.search.includes('sharedRoster') && u.hash.includes('shifts'), { timeout: 15000 }).catch(() => {}), page.evaluate(() => {
      const f = Object.assign(document.createElement('form'), { action: './share-roster', method: 'post', enctype: 'multipart/form-data' });
      f.innerHTML = '<input name="title"><input name="text"><input type="file" name="rosterFile">';
      const dt = new DataTransfer(); dt.items.add(new File(['{"shifts":[]}'], 'roster.json', { type: 'application/json' }));
      document.body.append(f); f.rosterFile.files = dt.files; f.submit();
    })]);
    await page.waitForTimeout(1500);
    await expect(page.locator('#shareTargetModal')).toBeVisible();
    await expect(page.locator('#shareTargetFileBadge')).toContainText('roster.json');
    expect(await cached(page, 'salary-shared-roster-v1')).toEqual([]);
    expect(await page.evaluate(() => location.search)).toBe('');
  });
});

test.describe('לחיצה על התראה', () => {
  // מפעילים את המטפל האמיתי בתוך ה-Service Worker עם אירוע מדומה
  const click = (worker, data, action = '') => worker.evaluate(async ([d, a]) => {
    const waits = [], opened = [], ev = new Event('notificationclick');
    const real = self.clients.openWindow;
    Object.defineProperty(self.clients, 'openWindow', { configurable: true, value: async u => { opened.push(u); } });
    Object.defineProperties(ev, { notification: { value: { data: d, close() {} } }, action: { value: a }, waitUntil: { value: p => waits.push(p) } });
    self.dispatchEvent(ev); await Promise.all(waits);
    Object.defineProperty(self.clients, 'openWindow', { configurable: true, value: real });
    return opened;
  }, [data, action]);

  test('סיום סיבוב מההתראה מסיים אותו באפליקציה הפתוחה', async ({ boot }) => {
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jerusalem' });
    const page = await boot({ ...live, shifts: [shift({ id: 'sh', date: today, start: '00:00', end: '23:59', trips: [{ id: 't1', startTime: '00:01', endTime: '', plannedStart: '', plannedEnd: '', startPoint: 'א', endPoint: 'ב', active: true }] })] });
    await ready(page);
    const [worker] = page.context().serviceWorkers();
    expect(await click(worker, { kind: 'active-trip', shiftId: 'sh', tripId: 't1' }, 'finish-trip')).toEqual([]);
    await page.waitForTimeout(400);
    expect((await storedShifts(page))[0].trips[0]).toMatchObject({ active: false, endTime: expect.stringMatching(/^\d\d:\d\d$/) });
  });

  test('כשהאפליקציה סגורה נפתח קישור עם הפעולה; קישור לאתר זר לא נפתח', async ({ boot, server }) => {
    const page = await boot(live); await ready(page);
    const [worker] = page.context().serviceWorkers();
    await page.goto('about:blank'); await page.waitForTimeout(300);
    expect(await click(worker, { kind: 'pre-trip', shiftId: 's 1', tripId: 't1' }, 'start-trip')).toEqual([`${server.url}/index.html?action=startTrip&shiftId=s%201&tripId=t1#today`]);
    expect(await click(worker, { url: '?view=summary&month=2026-12' })).toEqual([`${server.url}/?view=summary&month=2026-12`]);
    expect(await click(worker, { url: 'https://evil.example/' })).toEqual([]);
    expect(await click(worker, {})).toEqual([]);
  });
});
