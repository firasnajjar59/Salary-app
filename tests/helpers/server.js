// שרת סטטי שמגיש את קובצי האפליקציה בלי לשנות אותם.
// יוצא מן הכלל יחיד: ב-sw.js מוחלפת כתובת gstatic בתחליף מקומי ריק,
// כי Service Worker לא יכול לעלות בלי Firebase, והבדיקות רצות ללא רשת.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { APP_DIR } = require('./paths');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.pdf': 'application/pdf',
};
const FIREBASE_STUB = 'self.firebase=self.firebase||{initializeApp(){},messaging(){return{onBackgroundMessage(f){self.__onPush=f}}}};';

async function startServer(root = APP_DIR) {
  const overrides = new Map(); // נתיב ← פונקציה שמחזירה {status, body, type}
  const requests = [];
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    requests.push(p + url.search);
    const send = (status, body, type) => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Service-Worker-Allowed': '/' });
      res.end(body);
    };
    if (p === '/__firebase_stub.js') return send(200, FIREBASE_STUB, TYPES['.js']);
    const override = overrides.get(p);
    if (override) {
      const r = override(url);
      if (r) return send(r.status || 200, r.body ?? '', r.type || TYPES[path.extname(p)] || 'text/plain');
    }
    const file = path.join(root, p);
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(404, 'not found', 'text/plain');
    let body = fs.readFileSync(file);
    if (p === '/sw.js') body = body.toString('utf8').replace(/https:\/\/www\.gstatic\.com\/[^"']+/g, '/__firebase_stub.js');
    send(200, body, TYPES[path.extname(p)] || 'application/octet-stream');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {
    // localhost ולא 127.0.0.1: נדרש לאימות ביומטרי (WebAuthn)
    url: `http://localhost:${server.address().port}`,
    requests,
    override: (p, fn) => overrides.set(p, fn),
    reset: () => { overrides.clear(); requests.length = 0; },
    close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); }),
  };
}

module.exports = { startServer };
