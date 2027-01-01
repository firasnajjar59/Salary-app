importScripts("https://www.gstatic.com/firebasejs/12.18.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/12.18.0/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyAFDEs33DVG3O_RYz_b3yaAgJ1LYmNbbRQ",
  authDomain: "salary-app-507708.firebaseapp.com",
  projectId: "salary-app-507708",
  storageBucket: "salary-app-507708.firebasestorage.app",
  messagingSenderId: "671607022405",
  appId: "1:671607022405:web:05d26d5fbe92f49870542c"
});

// Explicit background Push handling.
// The backend sends data-only FCM messages. This service worker displays them
// even when the Salary App is closed.
const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const data = payload?.data || {};
  const title = data.title || "מחברת";
  const body = data.body || "";
  const targetUrl = data.url || data.deepLink || "";

  self.registration.showNotification(title, {
    body,
    icon: "./icon-192.png",
    badge: "./badge-mono-96.png",
    data: { url: targetUrl },
    tag: data.tag || data.reminderId || undefined,
    renotify: false
  });
});

const CACHE_NAME = 'notebook-v2.7.3';
const SHARED_ROSTER_CACHE = 'salary-shared-roster-v1';
const APP_FILES = [
  './',
  './index.html',
  './install.html',
  './manifest.json',
  './dd.json',
  './version.json',
  './privacy.html',
  './icon-192.png',
  './icon-512.png',
  './badge-mono-96.png',
  './css/app.css?v=134',
  './css/m3-expressive.css?v=137',
  './js/app.js?v=137',
  './js/native-bridge.js?v=128',
  './js/roster-import.js?v=128',
  './js/company-compare.js?v=136',
  './js/dispatcher-import.js?v=128',
  './js/push.js'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_FILES))
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(k => k !== CACHE_NAME && k !== SHARED_ROSTER_CACHE)
          .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

async function networkFirst(request, fallback){
  try{
    const response = await fetch(request, {cache:'no-store'});
    if(response && response.ok){
      const cache = await caches.open(CACHE_NAME);
      cache.put(request, response.clone()).catch(()=>{});
    }
    return response;
  }catch(e){
    return (await caches.match(request)) || (fallback ? await caches.match(fallback) : Response.error());
  }
}

async function handleSharedRosterPost(request){
  const appBase = self.registration?.scope || (self.location.origin + self.location.pathname.replace(/[^/]*$/, ''));
  try{
    const formData = await request.formData();
    let file = formData.get('rosterFile');
    if(!(file && typeof file.arrayBuffer === 'function')){
      for(const [, val] of formData.entries()){
        if(val && typeof val.arrayBuffer === 'function'){ file = val; break; }
      }
    }
    const text = String(formData.get('text') || '').trim();
    const title = String(formData.get('title') || '').trim();
    const cache = await caches.open(SHARED_ROSTER_CACHE);
    const meta = {
      name: file && file.name ? String(file.name) : '',
      type: file && file.type ? String(file.type) : '',
      text,
      title,
      ts: Date.now()
    };
    await cache.put(
      new Request(new URL('./__shared_roster_meta__', appBase).href),
      new Response(JSON.stringify(meta), { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
    );
    if(file && typeof file.arrayBuffer === 'function'){
      const buf = await file.arrayBuffer();
      await cache.put(
        new Request(new URL('./__shared_roster_file__', appBase).href),
        new Response(buf, { headers: { 'Content-Type': meta.type || 'application/octet-stream' } })
      );
    }else{
      await cache.delete(new Request(new URL('./__shared_roster_file__', appBase).href));
    }
  }catch(_){}
  const redirectUrl = new URL('./index.html?sharedRoster=1#shifts', appBase).href;
  return Response.redirect(redirectUrl, 303);
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if(url.origin !== self.location.origin) return;

  if(event.request.method === 'POST' && url.pathname.endsWith('/share-roster')){
    event.respondWith(handleSharedRosterPost(event.request));
    return;
  }

  if(event.request.method !== 'GET') return;

  // הדף הישן הוסר. גם בלי רשת לא מגישים עותק שלו שנשאר במטמון.
  if(event.request.mode === 'navigate' && /\/index-2(\.html)?$/.test(url.pathname)){
    event.respondWith(Response.redirect(new URL('./index.html' + url.search, url).href, 302));
    return;
  }

  if(event.request.mode === 'navigate'){
    event.respondWith(networkFirst(event.request, './index.html'));
    return;
  }

  if(
    url.pathname.endsWith('/version.json') ||
    url.pathname.endsWith('/dd.json') ||
    url.pathname.endsWith('/manifest.json') ||
    url.pathname.endsWith('/sw.js') ||
    url.pathname.endsWith('.js') ||
    url.pathname.endsWith('.css')
  ){
    event.respondWith(networkFirst(event.request));
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
      const copy=response.clone();
      caches.open(CACHE_NAME).then(cache=>cache.put(event.request,copy)).catch(()=>{});
      return response;
    }))
  );
});

self.addEventListener('message', event => {
  if(event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});


const finishedActiveTripIds = new Set();

self.addEventListener('notificationclose', event => {
  const data = event.notification?.data || {};
  if (data.kind !== 'active-trip') return;
  const shiftId = String(data.shiftId || '');
  const tripId = String(data.tripId || '');
  if (!tripId || finishedActiveTripIds.has(tripId)) return;

  const appBase = self.registration?.scope || (self.location.origin + self.location.pathname.replace(/[^/]*$/, ""));
  event.waitUntil((async () => {
    const clientList = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    });
    const existing = clientList.find(c => c.url && c.url.startsWith(appBase)) || clientList[0];
    if (existing) {
      try {
        existing.postMessage({
          type: 'ACTIVE_TRIP_DISMISSED',
          shiftId,
          tripId
        });
      } catch (_) {}
      return;
    }
    // No open window: re-pin silently up to 5 times while trip is active
    const repostCount = Number(data.repostCount || 0);
    if (repostCount >= 5) return;
    const title = event.notification?.title || '🚆 סיבוב פעיל';
    const body = event.notification?.body || 'הקש לסיום סיבוב או עריכה';
    await self.registration.showNotification(title, {
      body,
      icon: './icon-192.png',
      badge: './badge-mono-96.png',
      tag: event.notification?.tag || 'salary-active-trip',
      renotify: false,
      silent: true,
      requireInteraction: true,
      data: {
        ...data,
        repostCount: repostCount + 1
      },
      actions: [
        { action: 'finish-trip', title: '⏹ סיום סיבוב' },
        { action: 'edit-trip', title: '✏️ עריכה' }
      ]
    });
  })());
});

self.addEventListener('notificationclick', event => {
  const data = event.notification?.data || {};
  const action = String(event.action || '').trim();
  const appBase = self.registration?.scope || (self.location.origin + self.location.pathname.replace(/[^/]*$/, ""));

  // Pre-trip (10 minutes before planned trip) notification with Start Trip action
  if (data.kind === 'pre-trip') {
    event.notification.close();
    const shiftId = String(data.shiftId || '');
    const tripId = String(data.tripId || '');
    const fallbackQuery = action === 'start-trip'
      ? `./index.html?action=startTrip&shiftId=${encodeURIComponent(shiftId)}&tripId=${encodeURIComponent(tripId)}#today`
      : './index.html#today';
    const fallbackUrl = new URL(fallbackQuery, appBase).href;

    event.waitUntil((async () => {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });
      const existing = clientList.find(c => c.url && c.url.startsWith(appBase)) || clientList[0];
      if (existing) {
        try {
          existing.postMessage({
            type: 'ACTIVE_TRIP_ACTION',
            action: action || 'open',
            shiftId,
            tripId
          });
        } catch (_) {}
        if (action !== 'start-trip' && 'focus' in existing) {
          try { await existing.focus(); } catch (_) {}
        }
        return;
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fallbackUrl);
      }
    })());
    return;
  }

  // Active-trip mini widget notification with Finish / Edit actions
  if (data.kind === 'active-trip') {
    const shiftId = String(data.shiftId || '');
    const tripId = String(data.tripId || '');
    if (action === 'finish-trip') {
      if (tripId) {
        finishedActiveTripIds.add(tripId);
        setTimeout(() => finishedActiveTripIds.delete(tripId), 60000);
      }
      event.notification.close();
    }
    const fallbackQuery = action === 'finish-trip'
      ? `./index.html?action=finishTrip&shiftId=${encodeURIComponent(shiftId)}&tripId=${encodeURIComponent(tripId)}#today`
      : (action === 'edit-trip'
        ? `./index.html?action=editTrip&shiftId=${encodeURIComponent(shiftId)}&tripId=${encodeURIComponent(tripId)}#today`
        : './index.html#today');
    const fallbackUrl = new URL(fallbackQuery, appBase).href;

    event.waitUntil((async () => {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });
      const existing = clientList.find(c => c.url && c.url.startsWith(appBase)) || clientList[0];
      if (existing) {
        try {
          existing.postMessage({
            type: 'ACTIVE_TRIP_ACTION',
            action: action || 'open',
            shiftId,
            tripId
          });
        } catch (_) {}
        if (action !== 'finish-trip' && 'focus' in existing) {
          try { await existing.focus(); } catch (_) {}
        }
        return;
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(fallbackUrl);
      }
    })());
    return;
  }

  event.notification.close();

  const raw = String(data.url || "").trim();

  // No link for this notification: close it and do nothing else.
  if (!raw) {
    return;
  }

  let targetUrl = "";
  try {
    if (raw.startsWith("?")) {
      targetUrl = new URL(raw, appBase).href;
    } else if (raw.startsWith("./") || raw.startsWith("/")) {
      const resolved = new URL(raw, appBase);
      if (resolved.origin === self.location.origin) targetUrl = resolved.href;
    } else {
      const resolved = new URL(raw);
      if (resolved.origin === self.location.origin) targetUrl = resolved.href;
    }
  } catch (_) {}

  // Invalid / unsupported link: close only.
  if (!targetUrl) {
    return;
  }

  event.waitUntil((async () => {
    const clientList = await self.clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    for (const client of clientList) {
      if ("navigate" in client) {
        try { await client.navigate(targetUrl); } catch (_) {}
      }
      if ("focus" in client) return client.focus();
    }

    if (self.clients.openWindow) {
      return self.clients.openWindow(targetUrl);
    }
  })());
});
