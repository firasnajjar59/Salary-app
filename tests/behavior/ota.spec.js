// עדכוני OTA ועקביות מספרי הגרסה. נבדקים גם הכללים שקוד ה-Java אוכף על החבילה.
const fs = require('fs'), path = require('path');
const { test, expect } = require('../helpers/app');
const { APP_DIR, readApp, readJava, hasNative } = require('../helpers/paths');
const { fakeNative } = require('../helpers/native');

const info = JSON.parse(readApp('version.json')), index = readApp('index.html'), sw = readApp('sw.js'), app = readApp('js/app.js');

test.describe('עקביות גרסה', () => {
  test('מספר הגרסה זהה ב-app.js, ב-version.json וב-Service Worker', () => {
    expect(Number(/APP_VERSION\s*=\s*(\d+)/.exec(app)[1])).toBe(info.version);
    expect(app).toContain(info.displayVersion);
    expect(/CACHE_NAME = 'notebook-v([^']+)'/.exec(sw)[1]).toBe(info.displayVersion);
  });

  test('כל סקריפט ועיצוב נטענים עם אותה גרסה ב-index.html וב-Service Worker', () => {
    const refs = [...index.matchAll(/(?:src|href)="(?:\.\/)?((?:js|css)\/[^"]+)"/g)].map(m => m[1]);
    const cached = [...sw.matchAll(/'\.\/((?:js|css)\/[^']+)'/g)].map(m => m[1]).filter(f => !f.includes('/vendor/')); // ספריות צד שלישי נטענות רק לפי צורך
    expect(refs.length).toBeGreaterThanOrEqual(8);
    expect(cached.sort()).toEqual([...new Set(refs)].sort());
  });

  test('כל הקבצים שרשומים במטמון ובחבילת ה-OTA קיימים', () => {
    const files = [...[...sw.split('const APP_FILES = [')[1].split('];')[0].matchAll(/'\.\/([^'?]*)/g)].map(m => m[1] || 'index.html'), ...info.otaFiles];
    expect(files.filter(f => !fs.existsSync(path.join(APP_DIR, f)))).toEqual([]);
  });
});

test.describe('חבילת ה-OTA', () => {
  test('כל קובץ js ו-css שהדף טוען נכלל בחבילה', () => {
    const refs = [...index.matchAll(/(?:src|href)="(?:\.\/)?((?:js|css)\/[^"?]+)/g)].map(m => m[1]);
    expect(refs.filter(f => !info.otaFiles.includes(f))).toEqual([]);
    expect(info.otaFiles).toEqual(expect.arrayContaining(['version.json', 'index.html']));
  });

  test('הקבצים הקריטיים עוברים את סף הגודל שה-Java דורש', () => {
    test.skip(!hasNative(), 'מאגר Salary-app-native לא נמצא');
    const java = readJava('SalaryNativePlugin.java');
    const rules = [['indexFile', 'index.html'], ['appJs', 'js/app.js'], ['bridgeJs', 'js/native-bridge.js']];
    for (const [v, f] of rules) {
      const min = Number(new RegExp(`${v}\\.length\\(\\) < (\\d+)L`).exec(java)?.[1]);
      expect.soft(min, v).toBeGreaterThan(0);
      expect.soft(fs.statSync(path.join(APP_DIR, f)).size, f).toBeGreaterThanOrEqual(min);
    }
  });

  test('הנתיבים יחסיים ולא יוצאים מהתיקייה, כדי שה-Java לא ידלג עליהם', () => {
    expect(info.otaFiles.filter(f => /^[./\\]|\.\.|\\|\?/.test(f))).toEqual([]);
    expect(new Set(info.otaFiles).size).toBe(info.otaFiles.length);
  });

  test('האפליקציה עולה גם כשהסקריפטים מגיעים עם פרמטרים אחרים, כמו בתיקיית OTA', async ({ boot }) => {
    const page = await boot({ path: '/index.html?v=1&t=2' });
    expect(page.errors).toEqual([]);
    expect(await page.evaluate(() => [typeof SalaryNativeBridge, typeof RosterImport, typeof CompanyCompare, typeof DispatcherImport])).toEqual(Array(4).fill('object'));
  });
});

test.describe('מהלך העדכון בתוך האפליקציה', () => {
  const OTA = { hasUpdate: true, remoteWebVersion: 9999, remoteDisplayVersion: '9.9.9', baseUrl: 'https://example.invalid/', otaFiles: ['index.html', 'js/app.js'] };
  const go = async (boot, replies) => { const page = await boot({ init: [fakeNative(replies)] }); await page.clock.runFor(2200); await page.waitForTimeout(150); return page; };
  const last = (page, n) => page.evaluate(x => window.__native.last(x), n);

  test('עדכון זמין מציג באנר, והלחיצה מעבירה ל-Java את הגרסה ואת רשימת הקבצים', async ({ boot }) => {
    const page = await go(boot, { checkWebOtaUpdate: OTA });
    expect(await last(page, 'checkWebOtaUpdate')).toEqual({ currentWebVersion: info.version });
    await expect(page.locator('#updateBannerTitle')).toHaveText('עדכון מהיר v9.9.9 זמין');
    await page.locator('#applyUpdate').click();
    expect(await last(page, 'applyWebOtaUpdate')).toEqual({ remoteWebVersion: 9999, remoteDisplayVersion: '9.9.9', baseUrl: OTA.baseUrl, otaFiles: OTA.otaFiles });
    await expect(page.locator('#updateBannerNote')).toHaveText('העדכון הותקן! טוען מחדש את מחברת...');
  });

  test('כישלון בהורדה מציג שגיאה ומאפשר ניסיון חוזר', async ({ boot }) => {
    const page = await go(boot, { checkWebOtaUpdate: OTA, applyWebOtaUpdate: { ok: false, error: 'x' } });
    await page.locator('#applyUpdate').click();
    await expect(page.locator('#updateBannerNote')).toContainText('שגיאה בעדכון המהיר');
    await expect(page.locator('#applyUpdate')).toBeEnabled();
  });

  test('עדכון APK קודם לעדכון OTA', async ({ boot }) => {
    const page = await go(boot, { checkWebOtaUpdate: OTA, checkForUpdate: { hasUpdate: true, remoteVersionName: '3.0', remoteVersionCode: 50, apkUrl: 'https://example.invalid/a.apk' }, downloadAndInstallApk: { started: true } });
    await expect(page.locator('#updateBannerTitle')).toHaveText('גרסת אנדרואיד 3.0 זמינה');
    await page.locator('#applyUpdate').click();
    expect(await last(page, 'downloadAndInstallApk')).toEqual({ url: 'https://example.invalid/a.apk' });
  });

  test('אין עדכון: אין באנר', async ({ boot }) => {
    const page = await go(boot, {});
    await expect(page.locator('#updateBanner')).toBeHidden();
  });
});
