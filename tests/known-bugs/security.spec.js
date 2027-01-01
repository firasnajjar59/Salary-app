// באגים ידועים: אבטחה ופרטיות (X1–X5). הקוד המוזרק כאן רק מסמן משתנה בדף.
const { test, expect, KEYS } = require('../helpers/app');
const { readApp } = require('../helpers/paths');
const { shift } = require('../helpers/data');
const { knownBug } = require('../helpers/known-bug');
const { fakePush, fakeNotifications } = require('../helpers/push');

test('X1: כותרת של אירוע אישי מגיבוי מורצת כקוד בפרטי היום', async ({ boot }) => {
  const page = await boot({ ls: { [KEYS.events]: [{ id: 'e', date: '2026-12-15', title: '<img src=x onerror="window.__ran=1">', type: 'personal' }] } });
  await page.evaluate(() => openDayDetails('2026-12-15')); await page.waitForTimeout(300);
  knownBug('X1', { observed: { ran: await page.evaluate(() => window.__ran === 1) }, today: { ran: true }, fixed: { ran: false } });
});

test('X2: מזהה משמרת מגיבוי מורץ כקוד בלחיצה', async ({ boot }) => {
  const page = await boot({ shifts: [shift({ id: "x'+(window.__ran=1)+'" })] });
  await page.evaluate(() => { showAppTab('shifts'); for (const el of document.querySelectorAll('#shifts [onclick]')) if (/__ran/.test(el.getAttribute('onclick'))) { el.click(); break; } });
  knownBug('X2', { observed: { ran: await page.evaluate(() => window.__ran === 1) }, today: { ran: true }, fixed: { ran: false } });
});

test('X3: תזכורת שולחת לשרת את שעת המשמרת וה-DD, בניגוד למדיניות הפרטיות', async ({ boot }) => {
  const push = fakePush();
  const page = await boot({ shifts: [shift({ id: 'f', date: '2026-12-20', ddType: 'DD', ddNumber: '10' })], settings: { notificationPreferences: { shift: { enabled: true, leadMinutes: 60 } } }, ls: { [KEYS.pushDevice]: push.device }, init: [fakeNotifications], routes: push.routes });
  await page.clock.runFor(1600); await page.waitForTimeout(400);
  const body = push.posts.find(p => p.name === 'createReminder').body.body;
  const policySaysNo = readApp('privacy.html').includes('ואינם נשלחים לשרת פרטי של מפתח האפליקציה');
  knownBug('X3', { observed: /DD10/.test(body) && /06:00/.test(body) && policySaysNo, today: true, fixed: false });
});

test('X4: מאחורי מסך הנעילה אפשר להגיע במקלדת לגיבוי ולהוריד אותו', async ({ boot }) => {
  const page = await boot({ shifts: [shift({ id: 'a', notes: 'הערה פרטית' })], ls: { [KEYS.lock]: { enabled: true, credentialId: 'AAAA' } } });
  await expect(page.locator('#appLockOverlay')).toBeVisible();
  let downloaded = false; page.on('download', () => { downloaded = true; });
  await page.evaluate(() => { showAppTab('settings'); document.querySelectorAll('details').forEach(d => { d.open = true; }); document.getElementById('backupBtn').focus(); });
  await page.keyboard.press('Enter'); await page.waitForTimeout(400);
  // dataInDom נשאר גם אחרי התיקון: הנעילה חוסמת גישה, ואינה מצפינה
  const dataInDom = await page.evaluate(() => document.getElementById('shifts').innerHTML.includes('הערה פרטית'));
  knownBug('X4', { observed: { dataInDom, downloaded }, today: { dataInDom: true, downloaded: true }, fixed: { dataInDom: true, downloaded: false } });
});

test('X5: אין מדיניות CSP, ותצוגת ה-PDF אינה מבודדת', async () => {
  const html = readApp('index.html');
  const frame = /<iframe[^>]*id="pdfPreviewFrame"[^>]*>/.exec(html)[0];
  knownBug('X5', { observed: { csp: /Content-Security-Policy/i.test(html), sandbox: /\ssandbox/.test(frame) }, today: { csp: false, sandbox: false }, fixed: { csp: true, sandbox: true } });
});
