// index-2.html הוא הפניה בלבד (F1): לא נוגע בנתונים, לא עוקף נעילה, ולא מוגש מעותק ישן.
const { test, expect, KEYS, storedShifts } = require('../helpers/app');
const { readApp } = require('../helpers/paths');
const { shift } = require('../helpers/data');

const CACHE = /CACHE_NAME = '([^']+)'/.exec(readApp('sw.js'))[1];
const live = { clock: false, sw: true, settle: 1500 };
const ready = page => page.evaluate(async () => { await navigator.serviceWorker.ready; for (let i = 0; i < 50 && !navigator.serviceWorker.controller; i++) await new Promise(r => setTimeout(r, 100)); return !!navigator.serviceWorker.controller; });
const snapshot = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)])));
// עותק "ישן" של הדף במטמון, כמו אצל מי שביקר בו בעבר
const plantOld = page => page.evaluate(async name => {
  const c = await caches.open(name);
  for (const path of ['./index-2.html', './index-2']) await c.put(path, new Response('<title>OLD</title>OLD-APP', { headers: { 'Content-Type': 'text/html' } }));
}, CACHE);
const pathOf = page => new URL(page.url()).pathname;

test.afterEach(({ server }) => server.reset());

test('הדף אינו ניגש לנתונים ואינו טוען קוד חיצוני', () => {
  const html = readApp('index-2.html');
  expect(html.length).toBeLessThan(2000);
  expect(html).not.toMatch(/localStorage|sessionStorage|indexedDB|caches|serviceWorker|<script[^>]+src=|https?:\/\//);
});

test('ביקור בדף הישן לא משנה אף מפתח', async ({ boot, server }) => {
  server.override('/index.html', () => ({ status: 200, type: 'text/html', body: '<!doctype html><title>stub</title>' }));
  const page = await boot({ shifts: [shift({ id: 'a' })], settings: { baseRate: '60' } });
  const before = await snapshot(page);
  await page.goto(server.url + '/index-2.html'); await page.waitForURL('**/index.html**');
  expect(await snapshot(page)).toEqual(before);
});

test('קישור ישן שומר פרמטרים ומסך, בלי לולאה ובלי להיכנס להיסטוריה', async ({ boot, server }) => {
  const page = await boot({ shifts: [shift()] });
  server.requests.length = 0;
  const length = await page.evaluate(() => history.length);
  await page.goto(server.url + '/index-2.html?x=1#summary'); await page.waitForURL('**/index.html**');
  await page.waitForTimeout(800);
  expect(pathOf(page)).toBe('/index.html');
  expect(new URL(page.url()).search).toBe('?x=1');
  await expect(page.locator('#summary')).toBeVisible();
  expect(server.requests.filter(r => /^\/index(-2)?\.html/.test(r))).toEqual(['/index-2.html?x=1', '/index.html?x=1']);
  expect(await page.evaluate(() => history.length)).toBeLessThanOrEqual(length + 1);
  await page.goBack(); await page.waitForTimeout(500);
  expect(pathOf(page)).toBe('/index.html');
});

test('אי אפשר לעקוף דרכו את הנעילה', async ({ boot }) => {
  const page = await boot({ path: '/index-2.html', shifts: [shift()], ls: { [KEYS.lock]: { enabled: true, credentialId: 'AAAA' } } });
  await page.waitForURL('**/index.html**');
  await expect(page.locator('#appLockOverlay')).toBeVisible();
  expect(await page.evaluate(() => document.querySelector('main').inert)).toBe(true);
});

test('בלי JavaScript מפנה גם כן', async ({ browser, server }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(server.url + '/index-2.html'); await page.waitForURL('**/index.html**');
  await context.close();
});

for (const path of ['/index-2.html', '/index-2']) test(`עותק ישן במטמון לא מוגש בלי רשת: ${path}`, async ({ boot, server }) => {
  const page = await boot({ ...live, shifts: [shift({ id: 'a' })] });
  expect(await ready(page)).toBe(true);
  await plantOld(page);
  await page.context().setOffline(true);
  await page.goto(server.url + path + '#shifts'); await page.waitForTimeout(800);
  expect(pathOf(page)).toBe('/index.html');
  expect(await page.title()).not.toBe('OLD');
  expect((await storedShifts(page)).map(s => s.id)).toEqual(['a']);
  await page.context().setOffline(false);
});

test('שדרוג מה-SW הקודם, באותה גרסה: אחרי עלייה עם רשת העותק הישן כבר לא מוגש', async ({ boot, server }) => {
  const stub = s => s.replace(/https:\/\/www\.gstatic\.com\/[^"]+/g, '/__firebase_stub.js');
  const current = readApp('sw.js');
  const previous = current.replace(/  \/\/ הדף הישן הוסר[\s\S]*?\n  }\n\n/, '');
  expect(previous).not.toContain('index-2');
  server.override('/sw.js', () => ({ status: 200, type: 'text/javascript', body: stub(previous) }));
  const page = await boot({ ...live, shifts: [shift({ id: 'keep' })] });
  await ready(page); await plantOld(page);
  server.reset();
  await page.reload(); await page.waitForTimeout(2500);
  await expect(page.locator('#updateBanner')).toBeHidden(); // אותה גרסה: בלי באנר
  await page.context().setOffline(true);
  await page.goto(server.url + '/index-2.html'); await page.waitForTimeout(800);
  expect(pathOf(page)).toBe('/index.html');
  expect((await storedShifts(page)).map(s => s.id)).toEqual(['keep']);
  await page.context().setOffline(false);
});
