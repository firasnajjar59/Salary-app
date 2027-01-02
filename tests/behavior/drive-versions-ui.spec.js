// ממשק "גרסאות קודמות" והשוואה לפני שחזור (T-17): בדיקות UI מקצה לקצה מול window.driveVersions + Drive מדומה.
// החוזה: docs/DRIVE-VERSIONS-CONTRACT.md
const crypto = require('crypto');
const { test, expect, KEYS, storedShifts } = require('../helpers/app');
const { shift, leave, days, trip } = require('../helpers/data');
const { fakeDrive } = require('../helpers/drive');

const MINE = 'dev_ui_test';
const at = i => new Date(Date.parse('2026-11-01T10:00:00.000Z') + i * 864e5).toISOString();
const cloud = (shifts, data = {}, o = {}) => ({
  app: 'salary-work-hours',
  backupVersion: 1,
  exportedAt: at(0),
  sourceDeviceId: MINE,
  sourcePlatform: 'Android (PWA)',
  shiftCount: shifts.length,
  data: { shifts, settings: {}, payslips: {}, ...data },
  ...o,
});
const here = () => days('2026-12-01', 3);

async function start(boot, versions = [], { shifts = here(), settings, ls = {}, meta = {}, props = true, prepare, dialogs } = {}) {
  const drive = fakeDrive();
  versions.forEach((c, i) => {
    const text = JSON.stringify(c);
    drive.add(c, {
      modifiedTime: at(i),
      appProperties: props ? {
        deviceId: c.sourceDeviceId,
        platform: c.sourcePlatform,
        shiftCount: String(c.shiftCount),
        sha256: crypto.createHash('sha256').update(text).digest('hex'),
      } : undefined,
    });
  });
  prepare?.(drive);
  const page = await boot({
    shifts,
    settings,
    dialogs,
    ls: {
      [KEYS.device]: MINE,
      [KEYS.drive]: { connected: true, autoBackup: true, lastBackupAt: at(0), lastSyncedCloudModifiedAt: drive.modifiedTime, ...meta },
      ...ls,
    },
    routes: drive.routes,
  });
  await drive.signIn(page);
  return { page, drive };
}

async function openDriveSettings(page) {
  await page.evaluate(() => {
    if (typeof showAppTab === 'function') showAppTab('settings');
    const det = document.querySelector('#googleDriveSettingsCard details');
    if (det) det.open = true;
  });
}

test.describe('ממשק גרסאות קודמות ב-Google Drive', () => {
  test('כפתור כניסה מוסתר בניתוק, גלוי בחיבור, ורשימה מציגה תגיות, שגיאת קריאה ודפדוף', async ({ boot }) => {
    const pageOff = await boot({ shifts: here() });
    await openDriveSettings(pageOff);
    await expect(pageOff.locator('#cloudVersionsBtn')).toHaveClass(/hidden/);

    const items = Array.from({ length: 12 }, (_, i) =>
      cloud(days('2026-10-01', i + 1), {}, {
        sourceDeviceId: i === 11 ? MINE : 'dev_other',
        sourcePlatform: i === 11 ? 'Android (APK)' : i === 10 ? 'Android (PWA)' : 'iPhone Safari',
      })
    );
    const { page } = await start(boot, items, {
      prepare: d => {
        d.files[0].appProperties.replaces = 'f1';
        d.files[1].appProperties.incomplete = '1';
        d.add(null, { modifiedTime: at(12) }); // לא קריא בראש הרשימה
      },
    });
    await openDriveSettings(page);
    await expect(page.locator('#cloudVersionsBtn')).not.toHaveClass(/hidden/);
    await page.click('#cloudVersionsBtn');

    const modal = page.locator('#driveVersionsModal');
    await expect(modal).not.toHaveClass(/hidden/);
    const body = page.locator('#driveVersionsBody');

    // כרטיס לא קריא בראש הרשימה — ללא כפתור "שחזר"
    const firstCard = body.locator('.dv-card').first();
    await expect(firstCard).toHaveClass(/dv-card-err/);
    await expect(firstCard).toContainText('לא ניתן לקרוא את הגיבוי הזה');
    await expect(firstCard.locator('button[data-dv-action="compare"]')).toHaveCount(0);

    // תגיות "הגיבוי האחרון", "המכשיר הזה", "נשמר לפחות עד", "מכשיר אחר", ואזהרת גיבוי חלקי
    await expect(body).toContainText('הגיבוי האחרון');
    await expect(body).toContainText('המכשיר הזה');
    await expect(body).toContainText('נשמר לפחות עד');
    await expect(body).toContainText('מכשיר אחר');
    await expect(body).toContainText('נשמר כשחלק מהנתונים היו פגומים');

    // מקורות גיבוי בעברית עם הבחנה בין אפליקציית Android מקורית ל-PWA
    await expect(body).toContainText('אפליקציית אנדרואיד');
    await expect(body).toContainText('דפדפן אנדרואיד (PWA)');
    await expect(body).toContainText('אייפון (PWA)');

    // דפדוף: 10 פריטים ראשונים + כפתור "הצג עוד"
    await expect(body.locator('.dv-card')).toHaveCount(10);
    const loadMore = body.locator('button[data-dv-action="load-more"]');
    await expect(loadMore).toBeVisible();
    await loadMore.click();
    await expect(body.locator('.dv-card')).toHaveCount(13);
    await expect(loadMore).toHaveCount(0);
    expect(page.errors).toEqual([]);
  });

  test('מצב ריק מציג הודעה וכפתור גבה עכשיו', async ({ boot }) => {
    const { page } = await start(boot, []);
    await openDriveSettings(page);
    await page.click('#cloudVersionsBtn');

    const body = page.locator('#driveVersionsBody');
    await expect(body).toContainText('עדיין אין גיבויים ב-Google Drive');
    await expect(body.locator('button[data-dv-action="backup-now"]')).toContainText('גבה עכשיו');
    expect(page.errors).toEqual([]);
  });

  test('מסך השוואה מציג שורת הגדרות, אזהרת מחיקה עם הרחבה וסיכום שינויים', async ({ boot }) => {
    const mine = [
      shift({ id: 's0', date: '2026-12-01' }),
      shift({ id: 's1', date: '2026-12-02', notes: 'עריכה' }),
      shift({ id: 'o1', date: '2026-12-03' }),
      shift({ id: 'o2', date: '2026-12-04' }),
      shift({ id: 'o3', date: '2026-12-05' }),
      shift({ id: 'o4', date: '2026-12-06' }),
    ];
    const back = [
      shift({ id: 's0', date: '2026-12-01' }),
      shift({ id: 's1', date: '2026-12-02', start: '07:00' }),
      leave('sick', '2026-11-10', 100, { id: 'a1' }),
    ];
    const { page } = await start(boot, [cloud(back, { settings: { baseRate: '72' } })], {
      shifts: mine,
      settings: { baseRate: '60' },
    });
    await openDriveSettings(page);
    await page.click('#cloudVersionsBtn');
    await page.click('#driveVersionsBody button[data-dv-action="compare"]');

    const cmpModal = page.locator('#driveCompareModal');
    await expect(cmpModal).not.toHaveClass(/hidden/);
    const cmpBody = page.locator('#driveCompareBody');

    // שורת "הגדרות" (ולא "הגדרות שכר")
    const tableText = await cmpBody.locator('.dv-table-card').textContent();
    expect(tableText).toContain('הגדרות');
    expect(tableText).not.toContain('הגדרות שכר');
    expect(tableText).toContain('ערך אחד שונה');

    // אזהרת מחיקה עם 4 משמרות -> מציג 3 + כפתור "הצג את כולן (4)"
    await expect(cmpBody.locator('.dv-danger-card')).toContainText('4 משמרות קיימות רק במכשיר ויימחקו');
    await expect(cmpBody.locator('.dv-shift-lines li')).toHaveCount(3);
    const toggleBtn = cmpBody.locator('button[data-dv-action="toggle-only-here"]');
    await expect(toggleBtn).toContainText('הצג את כולן (4)');
    await toggleBtn.click();
    await expect(cmpBody.locator('.dv-shift-lines li')).toHaveCount(4);

    // סיכום תוספות, שינויים וזהות
    await expect(cmpBody).toContainText('משמרת אחת תתווסף');
    await expect(cmpBody).toContainText('משמרת אחת תוחזר לגרסה שבגיבוי');
    await expect(cmpBody).toContainText('משמרת אחת זהה');

    // כפתור חזרה לרשימה סוגר רק את מסך ההשוואה
    await page.click('#driveCompareFooter button[data-dv-action="back-to-list"]');
    await expect(cmpModal).toHaveClass(/hidden/);
    await expect(page.locator('#driveVersionsModal')).not.toHaveClass(/hidden/);
    expect(page.errors).toEqual([]);
  });

  test('גיבוי זהה מציג הודעת זהות ומסתיר את כפתור השחזור', async ({ boot }) => {
    const { page } = await start(boot, [cloud(here())], { shifts: here() });
    await openDriveSettings(page);
    await page.click('#cloudVersionsBtn');
    await page.click('#driveVersionsBody button[data-dv-action="compare"]');

    await expect(page.locator('#driveCompareBody')).toContainText('אין הבדלים בין הגיבוי לנתונים במכשיר');
    await expect(page.locator('#driveCompareFooter button[data-dv-action="confirm-restore"]')).toHaveCount(0);
    await expect(page.locator('#driveCompareFooter button[data-dv-action="download-current"]')).toHaveCount(0);
    await expect(page.locator('#driveCompareFooter button[data-dv-action="back-to-list"]')).toBeVisible();
    expect(page.errors).toEqual([]);
  });

  test('גיבוי ריק ונתונים מקומיים פגומים מציגים אזהרות וחוסמים הורדה', async ({ boot }) => {
    const { page } = await start(boot, [cloud([])], {
      shifts: here(),
      prepare: d => { d.files[0].appProperties.incomplete = '1'; },
    });
    await openDriveSettings(page);
    await page.click('#cloudVersionsBtn');
    await expect(page.locator('#driveVersionsBody button[data-dv-action="compare"]')).toBeVisible();
    // פוגמים את נתוני המשמרות המקומיים לפני ההשוואה כדי לבדוק localDamaged + downloadBlocked
    await page.evaluate(k => { localStorage.setItem(k, '{broken-json'); }, KEYS.shifts);
    await page.click('#driveVersionsBody button[data-dv-action="compare"]');

    const cmpBody = page.locator('#driveCompareBody');
    await expect(cmpBody).toContainText('הגיבוי ריק, וכל המשמרות במכשיר יימחקו');
    await expect(cmpBody).toContainText('הגיבוי נשמר כשחלק מהנתונים היו פגומים');
    await expect(cmpBody).toContainText('נתוני המכשיר: לא ניתן לקריאה');
    await expect(cmpBody).toContainText('עותק מהנתונים הפגומים יישמר לפני השחזור');

    const dlBtn = page.locator('#driveCompareFooter button[data-dv-action="download-current"]');
    await expect(dlBtn).toBeDisabled();
    expect(page.errors).toEqual([]);
  });

  test('קודי שגיאה: offline, auth, bad_record, changed ו-locked', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(days('2026-10-01', 2))], { shifts: here() });
    await openDriveSettings(page);

    // offline
    drive.on = async (kind, route) => { await route.abort(); return true; };
    await page.click('#cloudVersionsBtn');
    await expect(page.locator('#driveVersionsBody')).toContainText('אין חיבור');
    await expect(page.locator('#driveVersionsBody button[data-dv-action="retry"]')).toBeVisible();

    // auth
    drive.on = async (kind, route) => { await drive.fail(route, 401); return true; };
    await page.click('#driveVersionsBody button[data-dv-action="retry"]');
    await expect(page.locator('#driveVersionsBody button[data-dv-action="retry-auth"]')).toContainText('התחבר מחדש');

    // חזרה לתקין -> השוואה -> שינוי מקומי -> changed
    drive.on = null;
    await drive.signIn(page);
    await page.click('#driveVersionsBody button[data-dv-action="retry-auth"]');
    await page.click('#driveVersionsBody button[data-dv-action="compare"]');
    await expect(page.locator('#driveCompareModal')).not.toHaveClass(/hidden/);

    await page.evaluate(k => {
      const arr = JSON.parse(localStorage.getItem(k) || '[]');
      arr.push({ id: 'late', date: '2026-12-20', start: '08:00', end: '16:00', trips: [] });
      localStorage.setItem(k, JSON.stringify(arr));
    }, KEYS.shifts);
    await page.click('#driveCompareFooter button[data-dv-action="confirm-restore"]');
    await expect(page.locator('#driveCompareBody')).toContainText('השתנו');

    // locked -> סוגר חלונות
    await page.evaluate(() => {
      localStorage.setItem('salaryApp.biometricLock.v1', JSON.stringify({ enabled: true, credentialId: 'AAAA' }));
      document.querySelector('#driveCompareFooter button[data-dv-action="confirm-restore"]')?.click();
    });
    await expect(page.locator('#driveCompareModal')).toHaveClass(/hidden/);
    await expect(page.locator('#driveVersionsModal')).toHaveClass(/hidden/);
    expect(page.errors).toEqual([]);
  });

  test('הגנת XSS: מחרוזות זדוניות בפלטפורמה עוברות escape ואינן מורצות', async ({ boot }) => {
    const xss = '<img src=x onerror="window.__xssFired=true">';
    const { page } = await start(boot, [cloud(days('2026-10-01', 1), {}, { sourcePlatform: xss })], { shifts: here() });
    await openDriveSettings(page);
    await page.click('#cloudVersionsBtn');

    await expect(page.locator('#driveVersionsBody')).toContainText(xss);
    const fired = await page.evaluate(() => !!window.__xssFired);
    expect(fired).toBe(false);
    expect(page.errors).toEqual([]);
  });

  test('שחזור מלא דרך הממשק משחזר את המשמרות וטוען מחדש', async ({ boot }) => {
    const target = [shift({ id: 'restored_1', date: '2026-10-15', start: '07:00', end: '15:00', trips: [trip({ id: 'rt1' })] })];
    const { page } = await start(boot, [cloud(target)], { shifts: here() });
    await openDriveSettings(page);
    await page.click('#cloudVersionsBtn');
    await page.click('#driveVersionsBody button[data-dv-action="compare"]');

    await Promise.all([
      page.waitForEvent('load'),
      page.click('#driveCompareFooter button[data-dv-action="confirm-restore"]'),
    ]);
    await page.waitForTimeout(300);

    const shiftsAfter = await storedShifts(page);
    expect(shiftsAfter.map(s => s.id)).toEqual(['restored_1']);
    expect(page.errors).toEqual([]);
  });

  test('כפתור הברק הצף מוסתר בהגדרות ומעל חלונות גרסאות קודמות והשוואה לפני שחזור', async ({ boot }) => {
    const liveShift = shift({ id: 'live_dv', date: '2026-12-16', start: '08:00', end: '16:00' });
    const { page } = await start(boot, [cloud(days('2026-10-01', 2))], { shifts: [liveShift] });
    const fab = page.locator('#liveQuickFabWrap');
    await expect(fab).toBeVisible();

    await openDriveSettings(page);
    await expect(fab).toBeHidden();

    await page.click('#cloudVersionsBtn');
    await expect(page.locator('#driveVersionsModal')).not.toHaveClass(/hidden/);
    await expect(fab).toBeHidden();

    await page.click('#driveVersionsBody button[data-dv-action="compare"]');
    await expect(page.locator('#driveCompareModal')).not.toHaveClass(/hidden/);
    await expect(fab).toBeHidden();

    await page.click('#driveCompareFooter button[data-dv-action="back-to-list"]');
    await expect(fab).toBeHidden();
    await page.click('#closeDriveVersionsBtn');
    await expect(fab).toBeHidden();

    await page.evaluate(() => { if (typeof showAppTab === 'function') showAppTab('mainDashboard'); });
    await expect(fab).toBeVisible();
    expect(page.errors).toEqual([]);
  });

  test('סגירה בזמן "בודק…" או טעינה משאירה את שני החלונות סגורים', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(days('2026-10-01', 2))], { shifts: here() });
    await openDriveSettings(page);

    // 1. סגירה בזמן "בודק…" (compare)
    let releaseCompare;
    const compareGate = new Promise(r => { releaseCompare = r; });
    await page.click('#cloudVersionsBtn');
    await expect(page.locator('#driveVersionsBody button[data-dv-action="compare"]')).toBeVisible();

    drive.on = async (kind, route) => {
      if (route.request().url().includes('alt=media')) await compareGate;
      return false;
    };
    await page.click('#driveVersionsBody button[data-dv-action="compare"]');
    await expect(page.locator('#driveVersionsBody')).toContainText('בודק…');

    await page.click('#closeDriveVersionsBtn');
    await expect(page.locator('#driveVersionsModal')).toHaveClass(/hidden/);

    releaseCompare();
    await page.waitForTimeout(250);
    await expect(page.locator('#driveVersionsModal')).toHaveClass(/hidden/);
    await expect(page.locator('#driveCompareModal')).toHaveClass(/hidden/);

    // 2. סגירה בזמן טעינת רשימה (list)
    let releaseList;
    const listGate = new Promise(r => { releaseList = r; });
    drive.on = async (kind) => {
      if (kind === 'list') await listGate;
      return false;
    };
    await page.click('#cloudVersionsBtn');
    await expect(page.locator('#driveVersionsBody')).toContainText('טוען את רשימת הגיבויים');

    await page.click('#closeDriveVersionsBtn');
    await expect(page.locator('#driveVersionsModal')).toHaveClass(/hidden/);

    releaseList();
    await page.waitForTimeout(250);
    await expect(page.locator('#driveVersionsModal')).toHaveClass(/hidden/);
    await expect(page.locator('#driveCompareModal')).toHaveClass(/hidden/);
    expect(page.errors).toEqual([]);
  });

  test('פתיחה מחדש אינה מושפעת מתשובה ישנה של בדיקה או טעינה', async ({ boot }) => {
    const { page, drive } = await start(boot, [cloud(days('2026-10-01', 2))], { shifts: here() });
    await openDriveSettings(page);

    // פתיחה ראשונה + התחלת compare מעוכב
    let releaseOldCompare;
    const oldCompareGate = new Promise(r => { releaseOldCompare = r; });
    await page.click('#cloudVersionsBtn');
    await expect(page.locator('#driveVersionsBody button[data-dv-action="compare"]')).toBeVisible();

    drive.on = async (kind, route) => {
      if (route.request().url().includes('alt=media')) await oldCompareGate;
      return false;
    };
    await page.click('#driveVersionsBody button[data-dv-action="compare"]');
    await expect(page.locator('#driveVersionsBody')).toContainText('בודק…');

    // סגירה ופתיחה מחדש עם רשימה מעודכנת (גיבוי נוסף)
    await page.click('#closeDriveVersionsBtn');
    await expect(page.locator('#driveVersionsModal')).toHaveClass(/hidden/); // סוף אנימציית הסגירה. לחיצה בתוכה נבלעת
    drive.add(cloud(days('2026-11-15', 5), {}, { sourcePlatform: 'Android (APK)' }), {
      modifiedTime: at(5),
      appProperties: { deviceId: MINE, platform: 'Android (APK)', shiftCount: '5', sha256: crypto.createHash('sha256').update(JSON.stringify(cloud(days('2026-11-15', 5), {}, { sourcePlatform: 'Android (APK)' }))).digest('hex') },
    });
    await page.click('#cloudVersionsBtn');
    await expect(page.locator('#driveVersionsBody .dv-card')).toHaveCount(2);

    // משחררים את תשובת ה-compare הישנה — לא אמורה לפתוח השוואה או לשנות את הרשימה
    releaseOldCompare();
    await page.waitForTimeout(250);
    await expect(page.locator('#driveCompareModal')).toHaveClass(/hidden/);
    await expect(page.locator('#driveVersionsModal')).not.toHaveClass(/hidden/);
    await expect(page.locator('#driveVersionsBody .dv-card')).toHaveCount(2);
    await expect(page.locator('#driveVersionsBody')).toContainText('אפליקציית אנדרואיד');
    expect(page.errors).toEqual([]);
  });
});
