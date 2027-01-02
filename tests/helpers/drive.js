// Google Drive מדומה ברמת הרשת. הקוד האמיתי של האפליקציה רץ במלואו; שום בקשה לא יוצאת החוצה.
// file: התוכן (null = קובץ שנוצר ועוד לא הועלה אליו דבר, כשיש modifiedTime אחרי יצירה). כל העלאה מקבלת זמן חדש.
// on(kind, route, drive): התערבות בבקשה לפני התשובה. kind: list / get / create / upload. מחזירה true אם ענתה בעצמה.
function fakeDrive({ file = null, modifiedTime = '2026-12-16T07:00:00.000Z', on = null } = {}) {
  const drive = { file, modifiedTime, exists: !!file, on, uploads: [], requests: [] };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  const tick = () => { drive.clock = (drive.clock || Date.parse('2026-12-16T08:00:00.000Z')) + 5000; drive.modifiedTime = new Date(drive.clock).toISOString(); };
  // מכשיר אחר שכתב לאותו קובץ
  drive.otherWrites = content => { drive.file = content; drive.exists = true; tick(); };
  drive.accept = req => { drive.file = req.postDataJSON(); drive.uploads.push(drive.file); tick(); };
  drive.fail = (route, status = 500) => json(route, { error: { message: 'בדיקה' } }, status);
  drive.routes = [['https://www.googleapis.com/', async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    drive.requests.push(`${method} ${url.pathname}`);
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const kind = method === 'PATCH' ? 'upload' : method === 'POST' ? 'create' : url.searchParams.get('alt') === 'media' ? 'get' : 'list';
    if (drive.on && await drive.on(kind, route, drive)) return;
    if (kind === 'upload') { drive.accept(req); return json(route, { id: 'f1', modifiedTime: drive.modifiedTime }); }
    if (kind === 'create') { drive.created = req.postDataJSON(); drive.exists = true; return json(route, { id: 'f1', modifiedTime: drive.modifiedTime }); }
    if (kind === 'get') return json(route, drive.file ?? '');
    const size = drive.file === null ? '0' : String(JSON.stringify(drive.file).length);
    return json(route, { files: drive.exists || drive.file ? [{ id: 'f1', name: 'salary-app-backup.json', modifiedTime: drive.modifiedTime, size }] : [] });
  }]];
  drive.signIn = page => page.evaluate(() => { driveAccessToken = 'test'; driveTokenExpiresAt = Date.now() + 3600e3; });
  return drive;
}
module.exports = { fakeDrive };
