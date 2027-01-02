// Google Drive מדומה ברמת הרשת. הקוד האמיתי של האפליקציה רץ במלואו; שום בקשה לא יוצאת החוצה.
// כל גיבוי הוא קובץ נפרד ב-drive.files, מהחדש לישן. drive.file הוא התוכן של החדש ביותר.
// on(kind, route, drive): התערבות בבקשה לפני התשובה. kind: list / get / upload / patch / delete. מחזירה true אם ענתה בעצמה.
const crypto = require('crypto');
const text = content => (typeof content === 'string' ? content : JSON.stringify(content));
function fakeDrive({ file = null, modifiedTime = '2026-12-16T07:00:00.000Z', on = null } = {}) {
  const drive = { files: [], on, uploads: [], deleted: [], requests: [], n: 0 };
  let clock = Date.parse('2026-12-16T08:00:00.000Z');
  const now = () => new Date(clock += 5000).toISOString();
  drive.skip = ms => { clock += ms; };
  drive.add = (content, o = {}) => { const f = { id: `f${++drive.n}`, name: 'salary-app-backup.json', content, modifiedTime: o.modifiedTime || now(), appProperties: o.appProperties }; drive.files.push(f); drive.files.sort((a, b) => b.modifiedTime.localeCompare(a.modifiedTime)); return f; };
  Object.defineProperty(drive, 'file', { get: () => drive.files[0]?.content ?? null });
  Object.defineProperty(drive, 'modifiedTime', { get: () => drive.files[0]?.modifiedTime });
  if (file) drive.add(file, { modifiedTime });
  // גרסה ישנה של האפליקציה במכשיר אחר: מחליפה את תוכן הקובץ החדש ביותר, ולא מעדכנת את הפרטים שלו
  drive.otherWrites = content => { const f = drive.files[0] || drive.add(content); f.content = content; f.modifiedTime = now(); };
  drive.accept = req => {
    const [meta, content] = req.postData().split(/\r\n--[^\r]+(?:\r\n|$)/).map(p => p.split('\r\n\r\n').slice(1).join('\r\n\r\n'));
    drive.created = JSON.parse(meta); drive.uploads.push(JSON.parse(content));
    return drive.add(JSON.parse(content), { appProperties: drive.created.appProperties });
  };
  const cors = { 'access-control-allow-origin': '*' };
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: cors, body: text(body) });
  const view = f => { const t = f.content === null ? '' : text(f.content); return { id: f.id, name: f.name, modifiedTime: f.modifiedTime, size: String(Buffer.byteLength(t)), sha256Checksum: drive.noChecksum ? undefined : crypto.createHash('sha256').update(t).digest('hex'), appProperties: f.appProperties }; };
  drive.fail = (route, status = 500) => json(route, { error: { message: 'בדיקה' } }, status);
  drive.created200 = (route, f) => json(route, { id: f.id, modifiedTime: f.modifiedTime });
  drive.routes = [['https://www.googleapis.com/', async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method(), id = url.pathname.split('/files/')[1];
    drive.requests.push(`${method} ${url.pathname}`);
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' } });
    const kind = { PATCH: 'patch', POST: 'upload', DELETE: 'delete' }[method] || (id ? 'get' : 'list');
    if (drive.on && await drive.on(kind, route, drive)) return;
    if (kind === 'upload') return drive.created200(route, drive.accept(req));
    if (kind === 'list') { const from = Number(url.searchParams.get('pageToken') || 0), to = from + Number(url.searchParams.get('pageSize')); return json(route, { files: drive.files.slice(from, to).map(view), nextPageToken: drive.files.length > to ? String(to) : undefined }); }
    const f = drive.files.find(x => x.id === id);
    if (!f) return drive.fail(route, 404);
    if (kind === 'delete') { drive.files = drive.files.filter(x => x !== f); drive.deleted.push(f); return route.fulfill({ status: 204, headers: cors }); }
    if (kind === 'patch') { f.content = req.postDataJSON(); f.modifiedTime = now(); return json(route, { id, modifiedTime: f.modifiedTime }); }
    return json(route, f.content ?? '');
  }]];
  drive.signIn = page => page.evaluate(() => { driveAccessToken = 'test'; driveTokenExpiresAt = Date.now() + 3600e3; });
  return drive;
}
module.exports = { fakeDrive };
