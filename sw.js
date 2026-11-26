// Zyvorli service worker: the app opens instantly from the saved copy,
// and a fresh copy is fetched quietly in the background for next time.
// Bump V on every release so old copies are replaced.
const V = 'zyvorli-v11';
const FILES = ['./', 'index.html', 'config.js', 'supabase.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png', 'favicon.png', 'privacy.html', 'terms.html', 'legal.css'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => {
      const upgrade = keys.some(k => k !== V);
      return Promise.all(keys.filter(k => k !== V).map(k => caches.delete(k))).then(() => self.clients.claim()).then(() => {
        // an older version was running: reload open windows once so they use the new one
        if (upgrade) return self.clients.matchAll({ type: 'window' }).then(list => list.forEach(c => { try { c.navigate(c.url); } catch (e) {} }));
      });
    })
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return; // never cache Supabase calls
  e.respondWith(
    caches.match(req, { ignoreSearch: true }).then(hit => {
      const net = fetch(req).then(res => {
        if (res && res.ok) { const copy = res.clone(); caches.open(V).then(c => c.put(req, copy)); }
        return res;
      }).catch(() => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined));
      return hit || net;
    })
  );
});

// ---- Phone alerts (Web Push): messages, incoming calls, missed calls --------------
// The alert text is built by the server and never contains message text.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil((async () => {
    // A call alert that arrives late is useless: the missed-call alert follows instead.
    if (d.k === 'ring' && d.ts && Date.now() - d.ts > 45000) return;
    // If Zyvorli is open on screen the app already shows it live.
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some(w => w.visibilityState === 'visible')) return;
    const ring = d.k === 'ring';
    await self.registration.showNotification(d.title || 'Zyvorli', {
      body: d.body || '',
      icon: 'icon-192.png',
      badge: 'favicon.png',
      tag: d.tag || 'zv-msg',
      renotify: true,
      requireInteraction: ring,
      vibrate: ring ? [500, 250, 500, 250, 500, 250, 500] : (d.k === 'missed' ? [300, 150, 300] : [180, 90, 180]),
      timestamp: d.ts || Date.now(),
      data: d
    });
  })());
});

// Tapping an alert opens Zyvorli on the right chat (or the ringing screen).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || {};
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
      for (const c of list) {
        if ('focus' in c) {
          return c.focus().then(w => { try { (w || c).postMessage({ zv: 'open', d: d }); } catch (x) {} });
        }
      }
      if (self.clients.openWindow) {
        let h = '';
        try { h = '#zvn=' + encodeURIComponent(JSON.stringify({ k: d.k, uid: d.uid, gid: d.gid, call: d.call })); } catch (x) {}
        return self.clients.openWindow('./' + h);
      }
    })
  );
});

// If the phone's push address changes, the app saves the new one the next time it opens.
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => list.forEach(c => { try { c.postMessage({ zv: 'resub' }); } catch (x) {} })));
});
