// תחליפים ל-Firebase ולשרת ההתראות. שום בקשה לא יוצאת לשרת האמיתי; כל קריאה נרשמת ב-posts.
function fakePush() {
  const posts = [];
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
  const js = body => route => route.fulfill({ contentType: 'text/javascript', headers: cors, body });
  const routes = [
    ['firebase-app.js', js('export const initializeApp=()=>({});')],
    ['firebase-messaging.js', js('export const getMessaging=()=>({}),getToken=async()=>"test-token",onMessage=()=>{},isSupported=async()=>true;')],
    ['cloudfunctions.net', async route => {
      const req = route.request();
      if (req.method() === 'POST') posts.push({ name: new URL(req.url()).pathname.slice(1), body: req.postDataJSON(), secret: await req.headerValue('x-device-secret') });
      const body = req.url().endsWith('registerInstallation') ? { ok: true, deviceId: 'dev-new', deviceSecret: 'sec-new' } : { ok: true };
      return route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify(body) });
    }],
  ];
  return {
    posts, routes, take: () => posts.splice(0), names: () => posts.map(p => p.name),
    device: { deviceId: 'dev-1', deviceSecret: 'sec-1' },
  };
}
// הרשאת התראות ו-Service Worker מדומים בתוך הדף; ההתראות שהוצגו נרשמות ב-window.__shown
const fakeNotifications = () => {
  Object.defineProperty(Notification, 'permission', { get: () => 'granted' });
  window.__shown = [];
  const reg = {
    showNotification: async (title, options) => { window.__shown = window.__shown.filter(n => n.tag !== options.tag); window.__shown.push({ title, tag: options.tag, ...options, close() { window.__shown = window.__shown.filter(n => n !== this); } }); },
    getNotifications: async ({ tag } = {}) => window.__shown.filter(n => !tag || n.tag === tag),
  };
  Object.defineProperty(navigator.serviceWorker, 'ready', { get: () => Promise.resolve(reg) });
};
module.exports = { fakePush, fakeNotifications };
