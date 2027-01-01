// Google Drive מדומה ברמת הרשת. הקוד האמיתי של האפליקציה רץ במלואו; שום בקשה לא יוצאת החוצה.
function fakeDrive({ file = null, modifiedTime = '2026-12-16T07:00:00.000Z' } = {}) {
  const drive = { file, modifiedTime, uploads: [], requests: [] };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) });
  drive.routes = [['https://www.googleapis.com/', async route => {
    const req = route.request(), url = new URL(req.url());
    drive.requests.push(`${req.method()} ${url.pathname}`);
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    if (req.method() === 'PATCH') {
      drive.file = req.postDataJSON(); drive.uploads.push(drive.file); drive.modifiedTime = '2026-12-16T08:00:05.000Z';
      return json(route, { id: 'f1', modifiedTime: drive.modifiedTime });
    }
    if (req.method() === 'POST') { drive.created = req.postDataJSON(); return json(route, { id: 'f1', modifiedTime: drive.modifiedTime }); }
    if (url.searchParams.get('alt') === 'media') return json(route, drive.file);
    return json(route, { files: drive.file ? [{ id: 'f1', name: 'salary-app-backup.json', modifiedTime: drive.modifiedTime }] : [] });
  }]];
  drive.signIn = page => page.evaluate(() => { driveAccessToken = 'test'; driveTokenExpiresAt = Date.now() + 3600e3; });
  return drive;
}
module.exports = { fakeDrive };
