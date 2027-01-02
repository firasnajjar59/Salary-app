// גרסאות קודמות של הגיבוי ב-Google Drive (T-17): כל גיבוי קובץ נפרד, מאומת בקריאה חוזרת, וניקוי שמוחק רק מה שוודאי.
// Drive מדומה. ההנחות על Drive אמיתי מפורטות ב-docs/OPEN-TASKS.md.
const { test, expect, KEYS, stored, storedShifts } = require('../helpers/app');
const { days } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');

const MINE = 'dev_test', T0 = '2026-12-16T07:00:00.000Z';
const cloud = (n, sourceDeviceId = MINE, o = {}) => ({ app: 'salary-work-hours', backupVersion: 1, exportedAt: T0, sourceDeviceId, sourcePlatform: 'בדיקה', shiftCount: n, data: { shifts: days('2026-10-01', n), settings: {}, payslips: {} }, ...o });
const at = i => new Date(Date.parse('2026-04-01T00:00:00.000Z') + i * 864e5).toISOString();
// old: תוכן הגיבויים שכבר בענן, מהישן לחדש. המכשיר מסונכרן עם האחרון שבהם.
async function start(boot, old = [], { ls = {}, meta = {}, prepare } = {}) {
  const drive = fakeDrive();
  old.forEach((c, i) => drive.add(c, { modifiedTime: at(i) }));
  prepare?.(drive);
  const page = await boot({ shifts: days('2026-12-01', 3), ls: { [KEYS.device]: MINE, [KEYS.drive]: { connected: true, autoBackup: true, lastBackupAt: T0, lastSyncedCloudModifiedAt: drive.modifiedTime, ...meta }, ...ls }, routes: drive.routes });
  await drive.signIn(page);
  return { page, drive };
}
const backup = (page, silent = true) => page.evaluate(s => backupToDrive(s).then(r => (r ? 'ok' : 'skipped'), e => e.message), silent);
const change = (page, i = 1) => page.evaluate(n => { const s = JSON.parse(localStorage.getItem(KEY_SHIFTS)); s[0].notes = 'שינוי ' + n; localStorage.setItem(KEY_SHIFTS, JSON.stringify(s)); }, i);
const ids = drive => drive.files.map(f => f.id);

test('כל גיבוי הוא קובץ חדש, והקודמים נשארים כמו שהם', async ({ boot }) => {
  const { page, drive } = await start(boot, [cloud(5)]);
  for (let i = 0; i < 3; i++) { await change(page, i); expect(await backup(page)).toBe('ok'); }
  expect(drive.files).toHaveLength(4);
  expect(drive.files.at(-1).content).toEqual(cloud(5)); // הגיבוי מהגרסה הקודמת של האפליקציה
  expect(drive.requests.filter(r => /^(PATCH|DELETE)/.test(r))).toEqual([]);
  expect(drive.created).toMatchObject({ name: 'salary-app-backup.json', parents: ['appDataFolder'], appProperties: { deviceId: MINE, shiftCount: '3', exportedAt: drive.file.exportedAt } });
  for (const [k, v] of Object.entries(drive.created.appProperties)) expect(Buffer.byteLength(k + v)).toBeLessThanOrEqual(124); // המגבלה של Drive
});

test('בלי שינויים לא נוצר עותק נוסף שדוחק גרסאות קודמות', async ({ boot }) => {
  const { page, drive } = await start(boot);
  for (let i = 0; i < 4; i++) expect(await backup(page, i % 2 === 0)).toBe('ok');
  expect(drive.uploads).toHaveLength(1);
  await expect(page.locator('#cloudBackupStatus')).toContainText('אין שינויים');
  await change(page);
  expect(await backup(page)).toBe('ok');
  expect(drive.uploads).toHaveLength(2);
});

test('תוכן עם עברית, שורות חדשות ומפרידים חוזר מהענן בדיוק כמו שהיה', async ({ boot }) => {
  const notes = 'שורה\r\n--salary-x\r\nContent-Type: a\r\n\r\n"\\ 🚆 \u2028';
  const { page, drive } = await start(boot);
  await page.evaluate(n => { const s = JSON.parse(localStorage.getItem(KEY_SHIFTS)); s[0].notes = n; localStorage.setItem(KEY_SHIFTS, JSON.stringify(s)); }, notes);
  expect(await backup(page)).toBe('ok');
  expect(drive.file.data.shifts[0].notes).toBe(notes);
  await Promise.all([page.waitForEvent('load'), page.evaluate(() => { restoreFromDrive(); })]);
  expect((await storedShifts(page))[0].notes).toBe(notes);
});

test.describe('ניקוי', () => {
  const ten = Array.from({ length: 10 }, (_, i) => cloud(i + 1));
  test('נשמרים 10 האחרונים; הישן ביותר נמחק רק אחרי שהחדש נקרא בחזרה', async ({ boot }) => {
    const { page, drive } = await start(boot, ten);
    expect(await backup(page)).toBe('ok');
    expect(ids(drive)).toEqual(['f11', 'f10', 'f9', 'f8', 'f7', 'f6', 'f5', 'f4', 'f3', 'f2']);
    const steps = drive.requests.filter(r => /^(POST|DELETE)|f11$/.test(r));
    expect(steps).toEqual(['POST /upload/drive/v3/files', 'GET /drive/v3/files/f11', 'DELETE /drive/v3/files/f1']);
    expect(page.dialogs).toEqual([]);
  });
  test('האחרון מכל מכשיר נשמר גם כשהוא ישן, ורק האחרון', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(1, 'dev_a'), cloud(2, 'dev_a'), cloud(3, 'dev_b'), ...ten]);
    expect(await backup(page)).toBe('ok');
    expect(ids(drive).slice(10)).toEqual(['f3', 'f2']);
    expect(drive.deleted.map(f => f.id).sort()).toEqual(['f1', 'f4']);
  });
  test('מכשירים ישנים לא מצטברים בלי גבול: התקנה חדשה בכל יום במשך 60 יום', async ({ boot }) => {
    const { page, drive } = await start(boot, Array.from({ length: 60 }, (_, i) => cloud(i % 5 + 1, 'dev_' + i)));
    expect(await backup(page)).toBe('ok');
    expect(drive.files.length).toBe(10); // 10 מכשירים שונים כבר נמצאים בעשרת האחרונים
    for (let i = 0; i < 14; i++) { await change(page, i); expect(await backup(page)).toBe('ok'); expect(drive.files.length).toBeLessThanOrEqual(19); }
    expect(new Set(drive.files.map(f => f.content.sourceDeviceId)).size).toBe(10);
  });
  const bad = { 'לא קריא': '{"app":"salary', 'גרסה לא מוכרת': cloud(2, MINE, { backupVersion: 9 }), 'בלי מזהה מכשיר': cloud(2, MINE, { sourceDeviceId: undefined }), 'עוד אחד בלי מזהה': cloud(3, MINE, { sourceDeviceId: undefined }), 'משמרת פגומה': cloud(1, MINE, { data: { shifts: [{ id: 'x' }], settings: {}, payslips: {} } }), 'קובץ ריק': null };
  test('קבצים שתקינותם או מקורם לא ודאיים לא נמחקים ולא תופסים מקום של גיבוי תקין', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(9), ...Object.values(bad), ...ten]);
    expect(await backup(page)).toBe('ok');
    expect(drive.deleted.map(f => f.id).sort()).toEqual(['f1', 'f8']); // שני הגיבויים התקינים הישנים ביותר
    for (const content of Object.values(bad)) expect(drive.files.some(f => f.content === content || JSON.stringify(f.content) === JSON.stringify(content))).toBe(true);
  });
  test('פרטי קובץ שאינם תואמים לתוכן (גרסה ישנה החליפה אותו) לא קובעים: התוכן קובע', async ({ boot }) => {
    const { page, drive } = await start(boot, ten.slice(0, 9));
    drive.files.at(-1).appProperties = { deviceId: MINE, sha256: 'x' }; drive.files.at(-1).content = cloud(4, 'dev_old');
    for (let i = 0; i < 3; i++) { await change(page, i); await backup(page); }
    expect(drive.files.at(-1).content.sourceDeviceId).toBe('dev_old');
    expect(drive.deleted.map(f => f.id)).toEqual(['f2']);
  });
  test('כשל בכל שלב של הניקוי לא מכשיל את הגיבוי ולא מוחק מעבר למותר', async ({ boot }) => {
    for (const [step, skip] of [['list', 2], ['get', 2], ['delete', 0]]) {
      const { page, drive } = await start(boot, ten);
      let n = 0;
      drive.on = async (kind, route) => { if (kind === step && n++ >= skip) { await route.abort(); return true; } };
      expect(await backup(page)).toBe('ok');
      expect(drive.files).toHaveLength(11);
      await expect(page.locator('#cloudBackupStatus')).toContainText('הגיבוי הושלם');
      drive.on = null; await change(page);
      expect(await backup(page)).toBe('ok');
      expect(drive.files).toHaveLength(10);
    }
  });
  test('מתג הכיבוי מפסיק כל מחיקה, והגיבוי ממשיך לעבוד', async ({ boot }) => {
    const { page, drive } = await start(boot, ten);
    await page.evaluate(() => { driveCleanupEnabled = false; });
    for (let i = 0; i < 3; i++) { await change(page, i); expect(await backup(page)).toBe('ok'); }
    expect(drive.files).toHaveLength(13); expect(drive.deleted).toEqual([]);
  });
  // כללי השמירה כתובים כאן שוב, בנפרד מהקוד, ונבדקים על היסטוריות אקראיות (זרע קבוע)
  test('היסטוריות אקראיות: נמחק בדיוק מה שמותר למחוק, ושום גיבוי מוגן', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(1)]);
    let seed = 7; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
    const end = Date.parse('2026-12-16T07:00:00.000Z'), valid = f => !f.appProperties?.incomplete && !Object.values(bad).includes(f.content);
    const seen = { deleted: 0, held: 0, device: 0, unsure: 0 };
    for (let round = 0; round < 40; round++) {
      drive.files = []; drive.deleted = [];
      const devices = 1 + rnd(9), total = 8 + rnd(22), gap = [2, 6, 11][round % 3];
      for (let i = total; i > 0; i--) {
        const broken = rnd(6) === 0, content = broken ? Object.values(bad)[rnd(6)] : cloud(1 + rnd(5), rnd(3) ? MINE : 'dev_' + rnd(devices));
        const prev = drive.files[0], props = {};
        if (prev && rnd(7) === 0) props.replaces = prev.id;
        if (rnd(12) === 0) props.incomplete = '1';
        drive.add(content, { modifiedTime: new Date(end - i * gap * 864e5 - rnd(864e5)).toISOString(), appProperties: props });
      }
      drive.add(cloud(3), { modifiedTime: new Date(end).toISOString() });
      await page.evaluate(t => { saveDriveBackupMeta({ paused: null, lastSyncedCloudModifiedAt: t }); }, drive.modifiedTime);
      await change(page, 'r' + round);
      expect(await backup(page)).toBe('ok');

      const all = [...drive.files, ...drive.deleted].sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime));
      const now = Date.parse(all[0].modifiedTime), good = all.filter(valid), keep = new Map();
      all.filter(f => !valid(f)).forEach(f => keep.set(f.id, 'unsure'));
      all.filter(f => f.appProperties?.replaces && now - Date.parse(f.modifiedTime) <= 90 * 864e5).forEach(f => { keep.set(f.id, 'held'); keep.set(f.appProperties.replaces, 'held'); });
      [...new Set(good.map(f => f.content.sourceDeviceId))].forEach(d => { const f = good.find(x => x.content.sourceDeviceId === d); if (!keep.has(f.id)) keep.set(f.id, 'device'); });
      good.slice(0, 10).forEach(f => keep.set(f.id, 'recent'));
      const ids = list => list.map(f => f.id).sort();
      expect(ids(drive.deleted), `סבב ${round}`).toEqual(ids(all.filter(f => !keep.has(f.id))));
      expect(drive.files[0].id).toBe(all[0].id);
      seen.deleted += drive.deleted.length; drive.files.forEach(f => { if (keep.get(f.id) in seen) seen[keep.get(f.id)]++; });
    }
    for (const n of Object.values(seen)) expect(n).toBeGreaterThan(20); // כל הכללים אכן הופעלו
  });
  test('כל הגיבויים הקודמים פגומים: שום דבר לא נמחק, והחדש הוא העותק התקין', async ({ boot }) => {
    const { page, drive } = await start(boot, [...Array.from({ length: 15 }, () => '{"app":"salary'), cloud(3)]);
    expect(await backup(page)).toBe('ok');
    expect(drive.deleted).toEqual([]); expect(drive.files).toHaveLength(17);
  });
  test('גרסה שנמחקה בזמן שהרשימה פתוחה: הודעה, ושום דבר לא משתנה', async ({ boot }) => {
    const { page, drive } = await start(boot, ten);
    const before = await storedShifts(page);
    const { items } = await page.evaluate(() => window.driveVersions.list());
    expect(items.at(-1).id).toBe('f1');
    expect(await backup(page)).toBe('ok');
    expect(ids(drive)).not.toContain('f1');
    expect(await page.evaluate(() => window.driveVersions.compare('f1'))).toMatchObject({ ok: false, code: 'not_found' });
    expect(await storedShifts(page)).toEqual(before);
  });
  test('יותר ממאה קבצים שהצטברו כשהניקוי היה כבוי: כל הרשימה נקראת לפני מחיקה', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(3, 'dev_old'), ...Array.from({ length: 204 }, (_, i) => cloud(i % 5 + 1))]);
    expect(await backup(page)).toBe('ok');
    expect(drive.files).toHaveLength(11); expect(ids(drive).at(-1)).toBe('f1');
  });
  test('כשל בקריאת העמוד השני של הרשימה: לא מוחקים דבר', async ({ boot }) => {
    const { page, drive } = await start(boot, Array.from({ length: 120 }, (_, i) => cloud(i % 5 + 1)));
    drive.on = async (kind, route) => { if (kind === 'list' && route.request().url().includes('pageToken')) { await route.abort(); return true; } };
    expect(await backup(page)).toBe('ok');
    expect(drive.deleted).toEqual([]);
  });
  test('גם בלי חתימות תוכן מ-Drive הניקוי עובד, לפי קריאת התוכן', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(1, 'dev_a'), ...ten], { prepare: d => { d.noChecksum = true; d.files.at(-1).appProperties = { deviceId: MINE }; } });
    expect(await backup(page)).toBe('ok');
    expect(ids(drive)).toHaveLength(11); expect(ids(drive).at(-1)).toBe('f1');
  });
  test('עם חתימות תואמות לא מורידים את הגיבויים הישנים', async ({ boot }) => {
    const { page, drive } = await start(boot);
    for (let i = 0; i < 11; i++) { await change(page, i); await backup(page); }
    drive.requests.length = 0; await change(page, 'z'); expect(await backup(page)).toBe('ok');
    expect(drive.requests.filter(r => r.startsWith('GET /drive/v3/files/'))).toHaveLength(2); // הקיים לפני, והחדש אחרי
    expect(drive.files).toHaveLength(10);
  });
});

test.describe('גיבוי שהמשתמש אישר לגבות מעליו למרות האזהרה', () => {
  const DAY = 864e5;
  // מאשר גיבוי מעל גיבוי גדול, ומגבה עוד 12 פעמים במרווחי זמן של step ימים לפי השעון של Drive
  async function approveThenBackup(boot, step) {
    const { page, drive } = await start(boot, [cloud(30)], { meta: { lastSyncedCloudModifiedAt: '' } });
    expect(await backup(page)).toBe('skipped');
    expect(await backup(page, false)).toBe('ok');
    expect(drive.created.appProperties.replaces).toBe('f1');
    for (let i = 0; i < 12; i++) { drive.skip(step * DAY); await change(page, i); expect(await backup(page)).toBe('ok'); }
    return { page, drive };
  }
  test('נשמר 90 יום, גם כשהוא כבר לא בין 10 האחרונים', async ({ boot }) => {
    const { drive } = await approveThenBackup(boot, 7); // 84 יום
    expect(ids(drive)).toHaveLength(12);
    expect(drive.files.at(-1).content.data.shifts).toHaveLength(30);
  });
  test('אחרי 90 יום חל עליו הכלל הרגיל', async ({ boot }) => {
    const { drive } = await approveThenBackup(boot, 8); // 96 יום
    expect(ids(drive)).toHaveLength(10); expect(ids(drive)).not.toContain('f1');
  });
  test('גיבוי רגיל אינו מסמן את הקודם', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(5)]);
    expect(await backup(page)).toBe('ok');
    expect(drive.created.appProperties.replaces).toBeUndefined();
  });
});

test.describe('העותק התקין האחרון', () => {
  const eleven = Array.from({ length: 11 }, (_, i) => cloud(i + 1));
  test('הקובץ החדש נשמר קטוע: נמחק רק הוא, הקודמים נשארים, ויש הודעה', async ({ boot }) => {
    const { page, drive } = await start(boot, eleven);
    drive.on = async (kind, route) => { if (kind === 'upload') { const f = drive.accept(route.request()); f.content = JSON.stringify(f.content).slice(0, 50); await drive.created200(route, f); return true; } };
    expect(await backup(page, false)).toContain('לא זהה לנתונים שנשלחו');
    expect(ids(drive)).toEqual(Array.from({ length: 11 }, (_, i) => `f${11 - i}`));
    drive.on = null;
    expect(await backup(page)).toBe('ok'); expect(page.dialogs).toEqual([]);
  });
  test('אי אפשר לקרוא את החדש בחזרה: שום דבר לא נמחק, והפעם הבאה מזהה אותו', async ({ boot }) => {
    const { page, drive } = await start(boot, eleven);
    let n = 0;
    drive.on = async (kind, route) => { if (kind === 'get' && ++n === 2) { await route.abort(); return true; } };
    expect(await backup(page)).toBe('skipped');
    expect(drive.deleted).toEqual([]); expect(drive.files).toHaveLength(12);
    drive.on = null;
    expect(await backup(page)).toBe('ok');
    expect(drive.uploads).toHaveLength(1); expect(page.dialogs).toEqual([]);
  });
  test('גיבוי של נתונים פגומים שהמשתמש אישר: שום גיבוי קודם לא נמחק, וגם הוא עצמו לא נחשב תקין', async ({ boot }) => {
    const { page, drive } = await start(boot, eleven, { ls: { [KEYS.payslips]: '{"x"' } });
    expect(await backup(page)).toBe('skipped');
    expect(await backup(page, false)).toBe('ok');
    expect(drive.deleted).toEqual([]);
    expect(drive.created.appProperties.incomplete).toBe('1');
    await page.evaluate(k => localStorage.setItem(k, '{}'), KEYS.payslips); await change(page);
    expect(await backup(page)).toBe('ok');
    expect(drive.files.filter(f => !f.appProperties?.incomplete)).toHaveLength(10);
    expect(drive.files.filter(f => f.appProperties?.incomplete)).toHaveLength(1);
  });
  test('הרשימה ב-Drive עוד לא כוללת את הגיבוי החדש: לא מוחקים ולא מזהירים לשווא', async ({ boot }) => {
    const { page, drive } = await start(boot, eleven);
    drive.on = async (kind, route) => { if (kind === 'upload') { const f = drive.accept(route.request()); drive.files.shift(); drive.hidden = f; await drive.created200(route, f); return true; } if (kind === 'get' && drive.hidden && route.request().url().includes(drive.hidden.id)) { await route.fulfill({ body: JSON.stringify(drive.hidden.content), headers: { 'access-control-allow-origin': '*' } }); return true; } };
    expect(await backup(page)).toBe('ok');
    expect(drive.deleted).toEqual([]);
    await expect(page.locator('[data-drive-paused]:visible')).toHaveCount(0);
  });
  test('שני מכשירים באותו רגע: שני הגיבויים נשמרים, שום דבר לא נמחק, והמשתמש מקבל אזהרה', async ({ boot }) => {
    const other = cloud(7, 'dev_other');
    const { page, drive } = await start(boot, eleven);
    drive.on = async (kind, route) => { if (kind !== 'upload') return; const f = drive.accept(route.request()); drive.add(other); await drive.created200(route, f); return true; };
    expect(await backup(page)).toBe('ok');
    drive.on = null;
    expect(drive.files).toHaveLength(13); expect(drive.deleted).toEqual([]);
    expect(drive.file).toEqual(other); expect(drive.files[1].content.data.shifts).toHaveLength(3);
    await expect(page.locator('[data-drive-paused]:visible')).toContainText('7 משמרות');
    await change(page);
    expect(await backup(page)).toBe('skipped');
  });
});

test('גרסה ישנה של האפליקציה, שמכירה קובץ אחד, ממשיכה לקרוא ולעדכן את החדש ביותר', async ({ boot }) => {
  const { page, drive } = await start(boot, [cloud(5)]);
  expect(await backup(page)).toBe('ok');
  // בדיוק מה שהגרסה הישנה שולחת: החדש ביותר לפי זמן, והחלפת התוכן שלו
  const seen = await page.evaluate(async () => {
    const q = new URLSearchParams({ spaces: 'appDataFolder', q: "name='salary-app-backup.json' and trashed=false", fields: 'files(id,name,modifiedTime,size)', orderBy: 'modifiedTime desc', pageSize: '10' });
    const f = (await (await driveFetch('https://www.googleapis.com/drive/v3/files?' + q)).json()).files[0];
    return (await (await driveFetch(`https://www.googleapis.com/drive/v3/files/${f.id}?alt=media`)).json()).data.shifts.length;
  });
  expect(seen).toBe(3);
  drive.otherWrites(cloud(8, 'dev_old')); await change(page);
  expect(await backup(page)).toBe('skipped'); // הגרסה החדשה לא עוברת מעליו בלי אישור
  expect(drive.files.map(f => f.content.data.shifts.length)).toEqual([8, 5]);
  expect((await stored(page, KEYS.drive)).paused.shifts).toBe(8);
});
