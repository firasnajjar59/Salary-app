// התראות: סיבוב פעיל, תזכורת לפני סיבוב, ותזכורות דרך השרת (מדומה).
const { test, expect, stored, storedShifts, KEYS } = require('../helpers/app');
const { shift, leave, trip } = require('../helpers/data');
const { fakePush, fakeNotifications } = require('../helpers/push');

const today = (trips, o = {}) => shift({ id: 'sh', date: '2026-12-16', start: '06:00', end: '15:00', trips, ...o });
const planned = (o = {}) => trip({ id: 't1', source: 'dd', plannedStart: '10:08', plannedEnd: '11:16', plannedRb: 'RB10', ...o });
const shown = page => page.evaluate(() => window.__shown.map(n => ({ title: n.title, tag: n.tag, body: n.body, kind: n.data.kind, actions: n.actions.map(a => a.action) })));
const settle = page => page.waitForTimeout(150);

test.describe('התראות סיבוב במכשיר', () => {
  test('סיבוב פעיל מציג התראה עם סיום ועריכה, והסיום מסיר אותה', async ({ boot }) => {
    const page = await boot({ shifts: [today([planned()])], init: [fakeNotifications] });
    await page.evaluate(() => startPlannedTripNow('sh', 't1')); await settle(page);
    const active = (await shown(page)).filter(n => n.kind === 'active-trip');
    expect(active).toEqual([{ title: '🚆 סיבוב פעיל · 10:00', tag: 'salary-active-trip', body: 'תחנה א ← תחנה ב · עד 11:16 · RB10', kind: 'active-trip', actions: ['finish-trip', 'edit-trip'] }]);
    await page.evaluate(() => finishActiveTripNow('sh', 't1')); await settle(page);
    expect((await shown(page)).filter(n => n.kind === 'active-trip')).toEqual([]);
  });

  test('תזכורת עד 10 דקות לפני סיבוב, פעם אחת בלבד', async ({ boot }) => {
    const page = await boot({ shifts: [today([planned()])], init: [fakeNotifications] });
    await page.evaluate(() => { window.__shown = []; localStorage.removeItem(PRE_TRIP_NOTIF_SENT_KEY); return checkPreTripNotification(); });
    expect(await shown(page)).toEqual([expect.objectContaining({ title: '🚆 סיבוב מתחיל בעוד 8 דק׳ (10:08)', tag: 'salary-pre-trip-t1', actions: ['start-trip', 'open-today'] })]);
    await page.evaluate(() => { window.__shown = []; return checkPreTripNotification(); });
    expect(await shown(page)).toEqual([]);
  });

  test('אין תזכורת לסיבוב רחוק, כשהיא כבויה, או כשסיבוב אחר פעיל', async ({ boot }) => {
    for (const o of [
      { shifts: [today([planned({ plannedStart: '10:30' })])] }, { shifts: [today([planned()])], settings: { preTripNotifEnabled: false } },
      { shifts: [today([planned(), planned({ id: 't0', startTime: '09:00', active: true })])] },
    ]) {
      const page = await boot({ ...o, init: [fakeNotifications] });
      await page.evaluate(() => checkPreTripNotification());
      expect.soft((await shown(page)).filter(n => n.kind === 'pre-trip')).toEqual([]);
    }
  });

  test('בלי הרשאה לא מוצגת התראה', async ({ boot }) => {
    const page = await boot({ shifts: [today([planned()])], init: [fakeNotifications] });
    await page.evaluate(() => { window.__shown = []; window.Notification = { permission: 'default' }; return Promise.all([syncActiveTripNotification(), checkPreTripNotification()]); });
    expect(await shown(page)).toEqual([]);
  });
});

test.describe('תזכורות דרך השרת', () => {
  const prefs = o => ({ notificationPreferences: { shift: { enabled: true, leadMinutes: 60 }, ...o } });
  const start = async (boot, o = {}) => {
    const push = fakePush();
    const page = await boot({ shifts: [shift({ id: 'f', date: '2026-12-20', start: '06:00' })], settings: prefs(), init: [fakeNotifications], routes: push.routes, ...o, ls: { [KEYS.pushDevice]: push.device, ...o.ls } });
    await page.clock.runFor(1600); await page.waitForTimeout(400);
    return { page, push };
  };

  test('בפתיחה נוצרת תזכורת למשמרת עתידית, ובפתיחה חוזרת היא לא נשלחת שוב', async ({ boot }) => {
    const { page, push } = await start(boot, { shifts: [shift({ id: 'f', date: '2026-12-20', start: '06:00' }), shift({ id: 'past', date: '2026-12-10' })] });
    const created = push.take().filter(p => p.name === 'createReminder');
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ secret: 'sec-1', body: { deviceId: 'dev-1', type: 'shift', referenceId: 'f', sendAt: '2026-12-20T03:00:00.000Z', deepLink: '?view=shift&id=f' } });
    await page.reload(); await page.clock.runFor(1600); await page.waitForTimeout(400);
    expect(push.take().filter(p => p.name === 'createReminder')).toEqual([]);
  });

  test('מחיקת משמרת מבטלת את התזכורת; שינוי שעה יוצר אחת חדשה', async ({ boot }) => {
    const { page, push } = await start(boot); push.take();
    await page.evaluate(() => { shifts[0].start = '08:00'; localStorage.setItem(KEY_SHIFTS, JSON.stringify(shifts)); dispatchEvent(new CustomEvent('salary-shift-changed', { detail: { action: 'upsert', shiftId: 'f' } })); });
    await page.waitForTimeout(200);
    expect(push.take().map(p => [p.name, p.body.sendAt])).toEqual([['createReminder', '2026-12-20T05:00:00.000Z']]);
    await page.evaluate(() => deleteShift('f')); await page.waitForTimeout(200);
    expect(push.take().map(p => [p.name, p.body.type, p.body.referenceId])).toEqual([['cancelReminder', 'shift', 'f']]);
  });

  test('סיכום חודשי ושבועי נקבעים למועד הבא', async ({ boot }) => {
    const { push } = await start(boot, { settings: prefs({ monthly: { enabled: true, day: 1, time: '14:00' }, weekly: { enabled: true, day: 0, time: '18:00' } }) });
    const by = t => push.posts.find(p => p.name === 'createReminder' && p.body.type === t).body;
    expect(by('monthly_summary')).toMatchObject({ sendAt: '2027-01-01T12:00:00.000Z', deepLink: '?view=summary&month=2026-12' });
    expect(by('weekly_summary')).toMatchObject({ sendAt: '2026-12-20T16:00:00.000Z', deepLink: '?view=summary' });
  });

  test('בלי מכשיר רשום לא נשלחת שום בקשה לשרת', async ({ boot }) => {
    const { push } = await start(boot, { ls: { [KEYS.pushDevice]: null } });
    expect(push.posts).toEqual([]);
  });

  test('הפעלה מהכפתור רושמת מכשיר וטוקן', async ({ boot }) => {
    const { page, push } = await start(boot, { ls: { [KEYS.pushDevice]: null } });
    await page.evaluate(() => document.getElementById('enablePushNotifications').click());
    await page.waitForTimeout(500);
    expect(push.names().slice(0, 2)).toEqual(['registerInstallation', 'registerPushToken']);
    expect(push.posts[1]).toMatchObject({ secret: 'sec-new', body: { deviceId: 'dev-new', pushToken: 'test-token' } });
    expect(await stored(page, KEYS.pushDevice)).toMatchObject({ deviceId: 'dev-new', pushToken: 'test-token' });
  });
});

test.describe('קישורים מהתראות', () => {
  const t = () => [today([planned()])];
  test('התחלת סיבוב, סיום, ופתיחת משמרת וסיכום', async ({ boot }) => {
    let page = await boot({ shifts: t(), path: '/index.html?action=startTrip&shiftId=sh&tripId=t1#today' });
    expect((await storedShifts(page))[0].trips[0]).toMatchObject({ startTime: '10:00', active: true });
    expect(await page.evaluate(() => location.search)).toBe(''); // רענון לא יבצע את הפעולה שוב
    page = await boot({ shifts: [today([planned({ startTime: '09:00', active: true })])], path: '/index.html?action=finishTrip&shiftId=sh&tripId=t1#today' });
    expect((await storedShifts(page))[0].trips[0]).toMatchObject({ endTime: '10:00', active: false });
    page = await boot({ shifts: t(), path: '/index.html?view=shift&id=sh' });
    await expect(page.locator('#shiftDetailsPage')).toBeVisible();
    page = await boot({ shifts: t(), path: '/index.html?view=summary&month=2026-11' });
    await expect(page.locator('#summary')).toBeVisible();
    expect(await page.inputValue('#monthFilter')).toBe('2026-11');
    page = await boot({ path: '/index.html?action=addShift' });
    await expect(page.locator('#shiftModal')).toBeVisible();
  });
});
