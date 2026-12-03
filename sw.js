// Naikkan versi setiap kali file aplikasi diubah supaya HP mengambil versi baru.
const VERSION = 'jatah-v14';
// Font dan pembaca struk disimpan terpisah supaya tidak diunduh ulang setiap ada versi baru.
const CDN_CACHE = 'jatah-cdn';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'icons/dompi-favicon-48.png', 'icons/dompi-icon-192.png', 'icons/dompi-icon-512.png', 'icons/dompi-apple-180.png', 'icons/dompi-badge-96.png', 'icons/dompi-happy.png', 'icons/dompi-sad.png'];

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

/* ---------- Notifikasi ---------- */
// Pengirim terjadwal hanya mengirim jenisnya ("pagi"/"malam"). Angka dihitung di HP
// dari ringkasan yang disalin aplikasi ke IndexedDB.

function readSummary() {
  return new Promise(res => {
    let r;
    try { r = indexedDB.open('dompi-notif', 1); } catch (e) { res(null); return; }
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => {
      const d = r.result;
      try {
        const g = d.transaction('kv').objectStore('kv').get('summary');
        g.onsuccess = () => { d.close(); res(g.result || null); };
        g.onerror = () => { d.close(); res(null); };
      } catch (e) { d.close(); res(null); }
    };
    r.onerror = () => res(null);
  });
}

const pad2 = n => String(n).padStart(2, '0');
const isoOf = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const rpN = n => (n < 0 ? '−Rp' : 'Rp') + Math.round(Math.abs(n)).toLocaleString('id-ID');
const tgl = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }); };

function composeNotifs(kind, sum, now = new Date()) {
  const today = isoOf(now);
  const tmr = new Date(now); tmr.setDate(tmr.getDate() + 1);
  const t = sum && sum.days && sum.days[today];
  const prefs = (sum && sum.prefs) || { pagi: true, malam: true, gajian: true };
  const out = [];
  if (!t || !sum.configured) {
    if (prefs[kind] !== false) out.push({ tag: kind, title: 'Dompi', body: kind === 'malam' ? 'Sudah catat pengeluaran hari ini? Buka Dompi, yuk.' : 'Buka Dompi untuk melihat jatah hari ini.', act: kind === 'malam' ? 'catat' : '' });
    return out;
  }
  const besok = sum.days[isoOf(tmr)];
  const sisihkan = x => (x.tetap && x.tetap.length ? ' Sisihkan dulu: ' + x.tetap.map(([c, a]) => `${c} ${rpN(a)}`).join(', ') + '.' : '');

  if (kind === 'pagi') {
    if (t.payday && prefs.gajian) {
      out.push({ tag: 'gajian', title: 'Hari ini gajian!', body: 'Begitu gaji masuk, catat di Dompi.' + sisihkan(t) });
      return out;
    }
    if (prefs.pagi) {
      if (t.saldo < 0) out.push({ tag: 'pagi', title: 'Saldo minus', body: `Saldo ${rpN(t.saldo)}. Cek lagi catatanmu di Dompi.` });
      else out.push({ tag: 'pagi', title: `Jatah hari ini ${rpN(t.allowance)}`, body: t.daysLeft <= 1 ? `Saldo ${rpN(t.saldo)}. Hari ini hari terakhir sebelum gajian.` : `Saldo ${rpN(t.saldo)} untuk ${t.daysLeft} hari, sampai ${tgl(t.end)}.` });
    }
    if (besok && besok.payday && prefs.gajian) {
      out.push({ tag: 'gajian', title: 'Besok gajian', body: 'Tahan sehari lagi.' + sisihkan(besok) });
    }
    return out;
  }

  if (kind === 'malam' && prefs.malam) {
    if (t.left < 0) {
      out.push({ tag: 'malam', title: `Hari ini lewat jatah ${rpN(-t.left)}`, body: besok && !besok.payday ? `Jatah besok jadi ${rpN(besok.allowance)}. Sudah dicatat semua?` : 'Sudah dicatat semua? Ketuk untuk mencatat.', act: 'catat' });
    } else if (!t.n) {
      out.push({ tag: 'malam', title: 'Belum ada catatan hari ini', body: `Sisa jatah hari ini ${rpN(t.left)}. Ketuk untuk mencatat pengeluaran.`, act: 'catat' });
    } else {
      out.push({ tag: 'malam', title: `Sisa jatah hari ini ${rpN(t.left)}`, body: 'Ada pengeluaran yang belum dicatat? Ketuk untuk mencatat.', act: 'catat' });
    }
  }
  return out;
}

self.addEventListener('push', e => {
  let kind = 'pagi';
  try { const d = e.data && e.data.json(); if (d && (d.kind === 'pagi' || d.kind === 'malam')) kind = d.kind; } catch (err) { /* pakai pagi */ }
  e.waitUntil(readSummary().then(sum => {
    // Jenis yang dimatikan di Setelan tidak ditampilkan.
    const list = composeNotifs(kind, sum);
    return Promise.all(list.map(n => self.registration.showNotification(n.title, {
      body: n.body, tag: n.tag, renotify: true, lang: 'id',
      icon: 'icons/dompi-icon-192.png', badge: 'icons/dompi-badge-96.png',
      data: { act: n.act || '' }
    })));
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const act = (e.notification.data && e.notification.data.act) || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const c = list.find(w => new URL(w.url).pathname.startsWith(new URL(self.registration.scope).pathname));
    if (c) { c.postMessage({ type: 'notif', act }); return c.focus(); }
    return self.clients.openWindow(act ? `./?dari=notif&act=${act}` : './?dari=notif');
  }));
});
