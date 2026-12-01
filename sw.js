// Naikkan versi setiap kali file aplikasi diubah supaya HP mengambil versi baru.
const VERSION = 'jatah-v12';
// Font dan pembaca struk disimpan terpisah supaya tidak diunduh ulang setiap ada versi baru.
const CDN_CACHE = 'jatah-cdn';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/dompi-favicon-48.png', 'icons/dompi-icon-192.png', 'icons/dompi-icon-512.png', 'icons/dompi-apple-180.png', 'icons/dompi-happy.png', 'icons/dompi-sad.png'];

self.addEventListener('install', e => {
  // cache: 'reload' melewati cache HTTP browser, jadi yang tersimpan pasti file terbaru.
  e.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== CDN_CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === location.origin) {
    // File aplikasi: selalu cek versi terbaru ke server kalau ada internet, pakai simpanan kalau offline.
    e.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then(res => { if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); } return res; })
        .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
    );
    return;
  }

  // Font, pembaca struk, dan pembuat PDF dari CDN: ambil dari simpanan dulu, unduh sekali saja.
  if (/fonts\.(googleapis|gstatic)\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com/.test(url.host)) {
    e.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => {
        if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CDN_CACHE).then(c => c.put(req, copy)); }
        return res;
      }))
    );
  }
});
