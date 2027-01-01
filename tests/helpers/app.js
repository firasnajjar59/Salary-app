// נקודת הכניסה לכל הבדיקות: test עם השרת, ופונקציית boot שפותחת את האפליקציה במצב ידוע.
const { test: base, expect, chromium } = require('playwright/test');
const { startServer } = require('./server');
const { DD_TABLES } = require('./data');

const KEYS = {
  shifts: 'salaryApp.shifts.v1', settings: 'salaryApp.settings.v1', payslips: 'salaryApp.payslips.v1',
  ddTables: 'salaryApp.ddTables.v1', ddPrev: 'salaryApp.ddTablesPrev.v1', ddVersion: 'salaryApp.ddServerVersion.v1',
  mode: 'salaryApp.appMode.v1', androidPrompt: 'salaryApp.androidAppPromptDismissed.v1',
  drive: 'salaryApp.driveBackup.v1', device: 'salaryApp.deviceId.v1', lock: 'salaryApp.biometricLock.v1',
  events: 'salaryApp.personalCalendarEvents.v1', calPrefs: 'salaryApp.calendarPrefs.v1',
  leave: 'salaryApp.leaveBalance.v1', goal: 'salaryApp.netGoal.v1', theme: 'salaryApp.theme.v1', fonts: 'salaryApp.fonts.v1',
  reportTpl: 'salaryApp.reportTemplates.v1', pushDevice: 'salaryApp.pushDevice.v1', pushSync: 'salaryApp.pushReminderSync.v1',
  seen: 'salaryApp.dispatcherSeenHashes.v1', clipboard: 'salaryApp.dispatcherClipboardEnabled.v1', viewMode: 'salaryApp.shiftsViewMode.v1',
  activeMonth: 'salaryApp.activeMonth.v1', anim: 'salaryApp.animSpeed.v1', preTrip: 'salaryApp.preTripNotifSent.v1',
};

// כל הבדיקות רצות ב"עכשיו" קבוע, כדי שלא יישברו עם חילופי החודש. יום רביעי, 16.12.2026, 10:00.
const NOW = '2026-12-16T10:00:00+02:00';

const test = base.extend({
  server: [async ({}, use) => { const s = await startServer(); await use(s); await s.close(); }, { scope: 'worker' }],

  // boot({ shifts, settings, ls, now, path, sw, dialogs, permissions, routes, init })
  boot: async ({ browser, server }, use) => {
    const contexts = [];
    server.reset();
    await use(async (o = {}) => {
      const context = await browser.newContext({
        timezoneId: 'Asia/Jerusalem', locale: 'he-IL', viewport: { width: 412, height: 900 },
        serviceWorkers: o.sw ? 'allow' : 'block', permissions: o.permissions || [],
        reducedMotion: 'reduce', colorScheme: o.colorScheme || 'light', acceptDownloads: true, hasTouch: false,
      });
      contexts.push(context);
      context.external = []; // כתובות חיצוניות שהאפליקציה ניסתה לגשת אליהן
      await context.route(u => u.origin !== server.url, async route => {
        const url = route.request().url();
        context.external.push(url);
        for (const [match, handler] of o.routes || []) if (url.includes(match)) return handler(route);
        return route.abort();
      });
      if (o.clock !== false) await context.clock.install({ time: new Date(o.now || NOW) });

      const ls = {
        [KEYS.mode]: 'full', [KEYS.androidPrompt]: '1', [KEYS.ddVersion]: '999999', [KEYS.ddTables]: DD_TABLES,
        ...(o.shifts ? { [KEYS.shifts]: o.shifts } : {}), ...(o.settings ? { [KEYS.settings]: o.settings } : {}), ...(o.ls || {}),
      };
      await context.addInitScript(({ ls, origin }) => {
        if (location.origin !== origin) return;
        if (sessionStorage.getItem('__seeded') || localStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1'); localStorage.setItem('__seeded', '1');
        for (const [k, v] of Object.entries(ls)) if (v !== null) localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      }, { ls: o.seed === false ? {} : ls, origin: server.url });
      for (const fn of o.init || []) Array.isArray(fn) ? await context.addInitScript(fn[0], fn[1]) : await context.addInitScript(fn);

      const open = async (path = o.path || '/index.html') => {
        const page = await context.newPage();
        page.errors = []; page.dialogs = [];
        page.answer = o.dialogs || (() => true); // true = אישור, false = ביטול
        page.on('pageerror', e => page.errors.push(e.message));
        page.on('dialog', async d => {
          page.dialogs.push({ type: d.type(), message: d.message() });
          await (page.answer(d.message(), d.type()) === false ? d.dismiss() : d.accept()).catch(() => {});
        });
        await page.goto(server.url + path);
        await page.waitForFunction(() => document.readyState === 'complete');
        await page.waitForTimeout(o.settle ?? 350); // אתחולים שהאפליקציה דוחה ב-setTimeout
        return page;
      };
      const page = await open();
      page.openAnother = open;
      return page;
    });
    for (const c of contexts) await c.close();
  },
});

// --- פעולות חוזרות ---
const stored = (page, key) => page.evaluate(k => { const v = localStorage.getItem(k); try { return JSON.parse(v); } catch { return v; } }, key);
const storedShifts = page => stored(page, KEYS.shifts);
const calc = (page, shift) => page.evaluate(s => calcShift(s), shift);
// קביעת ערך בשדה עם האירועים שהדפדפן שולח. שדות התאריך והשעה מוסתרים מאחורי תצוגה מותאמת, ולכן לא fill().
const set = (page, values) => page.evaluate(v => {
  for (const [id, value] of Object.entries(v)) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`אין שדה ${id}`);
    if (el.type === 'checkbox') el.checked = value; else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }
}, values);
// אירועי salary-shift-changed שנשלחו מרגע הקריאה (עליהם נשענים התזכורות והגרסה הנייטיבית)
const recordEvents = page => page.evaluate(() => { window.__ev = []; addEventListener('salary-shift-changed', e => window.__ev.push(e.detail)); });
const events = page => page.evaluate(() => window.__ev);
const visible = (page, id) => page.evaluate(i => !document.getElementById(i).classList.contains('hidden'), id);
const money = n => Math.round(n * 100) / 100;

module.exports = { test, expect, chromium, KEYS, NOW, stored, storedShifts, calc, set, recordEvents, events, visible, money };
