// window.driveVersions (T-17): הלוגיקה של מסך "גרסאות קודמות", בלי ממשק. Drive מדומה.
// החוזה: docs/DRIVE-VERSIONS-CONTRACT.md
const { test, expect, KEYS, stored, storedShifts } = require('../helpers/app');
const { shift, leave, days, trip } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');

const MINE = 'dev_test';
const at = i => new Date(Date.parse('2026-11-01T00:00:00.000Z') + i * 864e5).toISOString();
const cloud = (shifts, data = {}, o = {}) => ({ app: 'salary-work-hours', backupVersion: 1, exportedAt: at(0), sourceDeviceId: MINE, sourcePlatform: 'בדיקה', shiftCount: shifts.length, data: { shifts, settings: {}, payslips: {}, ...data }, ...o });
const here = () => days('2026-12-01', 3);

// versions: מהישן לחדש. props=false: גיבוי מגרסה קודמת, בלי פרטים ברשימה.
async function start(boot, versions = [], { shifts = here(), settings, ls = {}, meta = {}, props = true, prepare, dialogs } = {}) {
  const drive = fakeDrive();
  versions.forEach((c, i) => {
    const text = JSON.stringify(c);
    drive.add(c, { modifiedTime: at(i), appProperties: props ? { deviceId: c.sourceDeviceId, platform: c.sourcePlatform, shiftCount: String(c.shiftCount), sha256: require('crypto').createHash('sha256').update(text).digest('hex') } : undefined });
  });
  prepare?.(drive);
  const page = await boot({ shifts, settings, dialogs, ls: { [KEYS.device]: MINE, [KEYS.drive]: { connected: true, autoBackup: true, lastBackupAt: at(0), lastSyncedCloudModifiedAt: drive.modifiedTime, ...meta }, ...ls }, routes: drive.routes });
  await drive.signIn(page);
  return { page, drive };
}
const api = (page, name, arg) => page.evaluate(([n, a]) => window.driveVersions[n](a), [name, arg]);
const snapshot = page => page.evaluate(() => Object.fromEntries(Object.keys(localStorage).filter(k => k !== '__seeded').sort().map(k => [k, localStorage.getItem(k)])));
const restore = async (page, token) => { await Promise.all([page.waitForEvent('load'), page.evaluate(t => { window.driveVersions.restore(t); }, token)]); await page.waitForTimeout(300); };

test.describe('רשימה', () => {
  test('מהחדש לישן, עם הפרטים שידועים בלי להוריד קבצים', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(days('2026-10-01', 5), {}, { sourceDeviceId: 'dev_other' }), cloud(here())], { prepare: d => { d.files[0].appProperties.replaces = 'f1'; } });
    const r = await api(page, 'list');
    expect(r).toMatchObject({ ok: true, partialError: '' });
    expect(r.items).toEqual([
      { id: 'f2', modifiedAt: at(1), isLatest: true, readable: true, shiftCount: 3, platform: 'בדיקה', device: 'this', partial: false, keptUntil: at(91) },
      { id: 'f1', modifiedAt: at(0), isLatest: false, readable: true, shiftCount: 5, platform: 'בדיקה', device: 'other', partial: false, keptUntil: at(91) },
    ]);
    expect(drive.requests.filter(x => /^GET .*\/files\//.test(x))).toEqual([]);
  });
  test('גיבוי מגרסה ישנה, תוכן שהוחלף וקובץ ריק: הפרטים לא ידועים', async ({ boot }) => {
    const { page } = await start(boot, [cloud(here())], { prepare: d => { d.add(null, { modifiedTime: at(2) }); d.files.find(f => f.id === 'f1').content = cloud(days('2026-09-01', 8)); } });
    const { items } = await api(page, 'list');
    expect(items[0]).toMatchObject({ id: 'f2', readable: false, isLatest: false, shiftCount: null });
    expect(items[1]).toMatchObject({ id: 'f1', isLatest: true, shiftCount: null, platform: null, device: null });
  });
  test('כשל בעמוד השני: מה שנטען נשאר, עם הודעה', async ({ boot }) => {
    const { page, drive } = await start(boot, Array.from({ length: 120 }, () => cloud(here())));
    drive.on = async (kind, route) => { if (kind === 'list' && route.request().url().includes('pageToken')) { await route.abort(); return true; } };
    const r = await api(page, 'list');
    expect(r.items).toHaveLength(100);
    expect(r.partialError).toContain('אין חיבור');
  });
  test('אין רשת, הרשאה שפגה, לא מחובר ונעול', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(here())]);
    drive.on = async (kind, route) => { await route.abort(); return true; };
    expect(await api(page, 'list')).toMatchObject({ ok: false, code: 'offline' });
    drive.on = async (kind, route) => { await drive.fail(route, 401); return true; };
    expect(await api(page, 'list')).toMatchObject({ ok: false, code: 'auth' });
    await drive.signIn(page);
    await page.evaluate(() => saveDriveBackupMeta({ connected: false }));
    expect(await api(page, 'list')).toMatchObject({ ok: false, code: 'not_connected' });
    await page.evaluate(() => { saveDriveBackupMeta({ connected: true }); localStorage.setItem('salaryApp.biometricLock.v1', JSON.stringify({ enabled: true, credentialId: 'AAAA' })); });
    const before = drive.requests.length;
    expect(await api(page, 'list')).toMatchObject({ ok: false, code: 'locked' });
    expect(drive.requests.length).toBe(before);
  });
  test('בלי הרשאה בתוקף ובלי שירות Google: מחזיר auth ולא נתקע', async ({ boot }) => {
    const { page } = await start(boot, [cloud(here())]);
    await page.evaluate(() => { driveAccessToken = ''; });
    expect(await api(page, 'list')).toMatchObject({ ok: false, code: 'auth' });
  });
});

test.describe('השוואה', () => {
  test('מה יימחק, מה ישתנה, מה יתווסף ומה זהה', async ({ boot }) => {
    const mine = [shift({ id: 'same', date: '2026-12-01' }), shift({ id: 'edit', date: '2026-12-02', notes: 'חדש', trips: [trip({ id: 't1' })] }), shift({ id: 'only', date: '2026-12-03', trips: [trip({ id: 't2' }), trip({ id: 't3' })], notes: 'x' })];
    const back = [shift({ id: 'same', date: '2026-12-01' }), shift({ id: 'edit', date: '2026-12-02', start: '07:00' }), leave('sick', '2026-11-05', 100, { id: 'added' })];
    const { page } = await start(boot, [cloud(back, { payslips: { '2026-11': { gross: 1 } } })], { shifts: mine });
    const before = await snapshot(page);
    const { ok, token, comparison: c } = await api(page, 'compare', 'f1');
    expect(ok).toBe(true); expect(token).toBeTruthy();
    expect(c.shiftCount).toEqual({ now: 3, after: 3 });
    expect(c.dateRange).toEqual({ now: { from: '2026-12-01', to: '2026-12-03' }, after: { from: '2026-11-05', to: '2026-12-02' } });
    expect(c.shifts.same).toBe(1);
    expect(c.shifts.onlyHere).toMatchObject([{ date: '2026-12-03', trips: 2, hasNote: true, hours: '06:00–15:00' }]);
    expect(c.shifts.added).toMatchObject([{ date: '2026-11-05', leaveLabel: 'יום מחלה', hours: '' }]);
    expect(c.shifts.changed).toMatchObject([{ date: '2026-12-02', now: { hours: '06:00–15:00' }, after: { hours: '07:00–15:00' } }]);
    expect(c.shifts.changed[0].fields.sort()).toEqual(['הערה', 'סיבובים', 'שעות'].sort());
    expect(c.payslips).toMatchObject({ inBackup: true, now: 0, after: 1, changed: 1 });
    expect(c.identical).toBe(false);
    expect(await snapshot(page)).toEqual(before); // השוואה אינה כותבת דבר
  });
  test('נתונים זהים, כולל משמרת ישנה בלי מזהה ושדות ברירת מחדל שחסרים', async ({ boot }) => {
    const old = here().map(sh => { const o = { ...sh }; delete o.id; delete o.extraLoopType; return o; });
    const { page } = await start(boot, [cloud(old)], { shifts: here() });
    const { comparison: c } = await api(page, 'compare', 'f1');
    expect(c.shifts).toMatchObject({ onlyHere: [], added: [], changed: [], same: 3 });
    expect(c.identical).toBe(true);
  });
  test('מה שלא בגיבוי לא משתנה, ומוצג כך', async ({ boot }) => {
    const { page } = await start(boot, [cloud(here(), { settings: { baseRate: '70' } })], { settings: { baseRate: '60' }, ls: { [KEYS.events]: [{ id: 'e1', date: '2026-12-20', title: 'x' }] } });
    const { comparison: c } = await api(page, 'compare', 'f1');
    expect(c.settingsChanged).toBeGreaterThan(0);
    expect(c.ddTables).toBe('not_in_backup');
    expect(c.personalEvents).toEqual({ inBackup: false, now: 1, after: 1, changed: 0 });
    expect(c.preferences.notInBackup).toBeGreaterThan(0);
    expect(c.preferences.changed).toBe(0);
  });
  test('רק ההגדרות שונות: לא זהה', async ({ boot }) => {
    const { page } = await start(boot, [cloud(here(), { settings: { baseRate: '70' } })], { settings: { baseRate: '60' } });
    const { comparison: c } = await api(page, 'compare', 'f1');
    expect(c.shifts.same).toBe(3);
    expect(c.settingsChanged).toBe(1);
    expect(c.identical).toBe(false);
  });
  test('גיבוי ריק וגיבוי חלקי מסומנים', async ({ boot }) => {
    const { page } = await start(boot, [cloud([])], { prepare: d => { d.files[0].appProperties.incomplete = '1'; } });
    const { comparison: c } = await api(page, 'compare', 'f1');
    expect(c.warnings).toEqual({ emptyBackup: true, partialBackup: true, localDamaged: false });
  });
  test('גיבוי לא קריא, רשומה פגומה וגיבוי שנמחק', async ({ boot }) => {
    const { page } = await start(boot, [cloud([shift({ date: 'לא תאריך' })]), cloud(here())], { prepare: d => { d.add('{"שבור', { modifiedTime: at(5) }); } });
    expect(await api(page, 'compare', 'f3')).toMatchObject({ ok: false, code: 'unreadable' });
    expect(await api(page, 'compare', 'f1')).toMatchObject({ ok: false, code: 'bad_record' });
    expect(await api(page, 'compare', 'nope')).toMatchObject({ ok: false, code: 'not_found' });
    expect(await api(page, 'restore', 'anything')).toMatchObject({ ok: false, code: 'stale' });
  });
  test('ההשוואה לא מוסיפה למיפוי הכפילויות של המשמרות הפעילות', async ({ boot }) => {
    const twin = shift({ id: 'a', date: '2026-10-01' });
    const { page } = await start(boot, [cloud([twin, { ...twin, id: 'b' }])]);
    const { comparison: c } = await api(page, 'compare', 'f1');
    expect(c.shiftCount.after).toBe(1);
    expect(await page.evaluate(() => window.mergedShiftIds())).toEqual([]);
  });
  test('גיבוי ישן בלי מזהים: התאמה לפי תוכן, ואז לפי תאריך ושעות', async ({ boot }) => {
    const strip = sh => { const o = { ...sh }; delete o.id; return o; };
    const mine = [shift({ id: 'a', date: '2026-12-01', notes: 'ראשונה' }), shift({ id: 'b', date: '2026-12-01', notes: 'שנייה' }), shift({ id: 'c', date: '2026-12-02', notes: 'חדש' })];
    const { page } = await start(boot, [cloud([strip(mine[1]), strip(mine[0]), strip({ ...mine[2], notes: 'ישן' })])], { shifts: mine });
    const { comparison: c } = await api(page, 'compare', 'f1');
    expect(c.shifts).toMatchObject({ same: 2, onlyHere: [], added: [], changed: [{ date: '2026-12-02', fields: ['הערה'] }] });
  });
  test('נתוני המשמרות במכשיר פגומים', async ({ boot }) => {
    const { page } = await start(boot, [cloud(here())], { shifts: '{שבור' });
    const { comparison: c } = await api(page, 'compare', 'f1');
    expect(c.warnings.localDamaged).toBe(true);
    expect(c.shifts).toBeNull();
    expect(c.shiftCount).toEqual({ now: null, after: 3 });
    expect(c.downloadBlocked).toContain('פגומים');
  });
});

test.describe('שחזור', () => {
  const two = () => [cloud(days('2026-10-01', 7)), cloud(here())];

  test('גרסה ישנה: הנתונים משוחזרים, והגיבוי הבא נשמר כקובץ חדש בלי אזהרה ומגן על מה שהיה אחרון', async ({ boot }) => {
    const { page, drive } = await start(boot, two());
    const { token } = await api(page, 'compare', 'f1');
    await restore(page, token);
    expect(await storedShifts(page)).toHaveLength(7);
    expect(await stored(page, KEYS.drive)).toMatchObject({ pendingReplaces: 'f2', paused: null });
    await drive.signIn(page);
    expect(await page.evaluate(() => { const s = JSON.parse(localStorage.getItem(KEY_SHIFTS)); s[0].notes = 'אחרי'; localStorage.setItem(KEY_SHIFTS, JSON.stringify(s)); return backupToDrive(true).then(r => !!r); })).toBe(true);
    expect(drive.files).toHaveLength(3);
    expect(drive.created.appProperties.replaces).toBe('f2');
    expect(drive.deleted).toEqual([]);
    expect((await stored(page, KEYS.drive)).pendingReplaces).toBe('');
  });
  test('הגרסה החדשה ביותר: בלי סימון הגנה', async ({ boot }) => {
    const { page } = await start(boot, two(), { shifts: days('2026-08-01', 1) });
    const { token } = await api(page, 'compare', 'f2');
    await restore(page, token);
    expect(await storedShifts(page)).toHaveLength(3);
    expect((await stored(page, KEYS.drive)).pendingReplaces).toBe('');
  });
  test('רק ההשוואה האחרונה ניתנת לשחזור', async ({ boot }) => {
    const { page } = await start(boot, two());
    const first = await api(page, 'compare', 'f1');
    await api(page, 'compare', 'f2');
    expect(await api(page, 'restore', first.token)).toMatchObject({ ok: false, code: 'stale' });
    expect(await storedShifts(page)).toHaveLength(3);
  });
  test('הנתונים השתנו בזמן שההשוואה פתוחה: לא משחזרים, ומחזירים השוואה מעודכנת', async ({ boot }) => {
    const { page } = await start(boot, two());
    const { token } = await api(page, 'compare', 'f1');
    await page.evaluate(() => { const s = JSON.parse(localStorage.getItem(KEY_SHIFTS)); s.pop(); localStorage.setItem(KEY_SHIFTS, JSON.stringify(s)); });
    const r = await api(page, 'restore', token);
    expect(r).toMatchObject({ ok: false, code: 'changed', comparison: { shiftCount: { now: 2, after: 7 } } });
    expect(await storedShifts(page)).toHaveLength(2);
    await restore(page, r.token);
    expect(await storedShifts(page)).toHaveLength(7);
  });
  test('אחסון מלא באמצע: שום נתון לא משתנה', async ({ boot }) => {
    const { page } = await start(boot, [cloud(days('2026-10-01', 7), { settings: { baseRate: '70' }, payslips: { '2026-11': {} } })], { settings: { baseRate: '60' } });
    const { token } = await api(page, 'compare', 'f1');
    const before = await snapshot(page);
    await page.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === KEY_PAYSLIPS && v.includes('2026-11')) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
    expect(await api(page, 'restore', token)).toMatchObject({ ok: false, code: 'failed', message: expect.stringContaining('אין מספיק מקום') });
    expect(await snapshot(page)).toEqual(before);
  });
  test('ננעלה אחרי ההשוואה: לא משחזרים', async ({ boot }) => {
    const { page } = await start(boot, two());
    const { token } = await api(page, 'compare', 'f1');
    const before = await storedShifts(page);
    await page.evaluate(() => localStorage.setItem('salaryApp.biometricLock.v1', JSON.stringify({ enabled: true, credentialId: 'AAAA' })));
    expect(await api(page, 'restore', token)).toMatchObject({ ok: false, code: 'locked' });
    expect(await storedShifts(page)).toEqual(before);
  });
});

test('הכפתור של המסך (כשיתווסף) מוסתר כשאין חיבור', async ({ boot }) => {
  const { page } = await start(boot);
  const hidden = () => page.evaluate(() => document.getElementById('cloudVersionsBtn').classList.contains('hidden'));
  await page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<button id="cloudVersionsBtn"></button>'); renderCloudBackupStatus(); });
  expect(await hidden()).toBe(false);
  await page.evaluate(() => saveDriveBackupMeta({ connected: false }));
  expect(await hidden()).toBe(true);
});
