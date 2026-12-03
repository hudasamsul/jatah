'use strict';

/* ================= Data dasar ================= */

const KELUAR = ['Makan', 'Rokok', 'Transport', 'Kebutuhan mandi', 'Pulsa', 'Kos', 'Tabungan', 'Bayar utang', 'Lain-lain'];
const MASUK = ['Gaji', 'Pinjaman', 'Jual barang', 'Pemasukan lain'];
const COLORS = {
  'Makan': '#FF9F1C', 'Rokok': '#C9C9C9', 'Transport': '#5CC8FF', 'Kebutuhan mandi': '#C3A6FF',
  'Pulsa': '#7BE495', 'Kos': '#FF7AA2', 'Tabungan': '#FFD23F', 'Bayar utang': '#FF8A80', 'Lain-lain': '#F2F2F2',
  'Gaji': '#7BE495', 'Pinjaman': '#FFD23F', 'Jual barang': '#5CC8FF', 'Pemasukan lain': '#F2F2F2'
};

// Pengaturan umum untuk pengguna baru. Angka pribadi masuk lewat QR setup (#setup=...) yang dibuat di laptop,
// jadi tidak ikut tersimpan di kode yang dipublikasikan.
const DEFAULTS = {
  configured: false,
  paydayDay: 25,
  salary: 0,
  anchorDate: '',
  anchorBalance: 0,
  savingsTarget: 0,
  template: [
    { cat: 'Kos', amount: 0, type: 'tetap' },
    { cat: 'Tabungan', amount: 0, type: 'tetap' },
    { cat: 'Pulsa', amount: 0, type: 'tetap' },
    { cat: 'Makan', amount: 0, type: 'harian' },
    { cat: 'Transport', amount: 0, type: 'harian' },
    { cat: 'Kebutuhan mandi', amount: 0, type: 'harian' },
    { cat: 'Lain-lain', amount: 0, type: 'harian' }
  ],
  overrides: {},
  quick: [
    { label: 'Makan', cat: 'Makan', amount: 15000 },
    { label: 'Minum', cat: 'Makan', amount: 5000 },
    { label: 'Transport', cat: 'Transport', amount: 10000 },
    { label: 'Jajan', cat: 'Lain-lain', amount: 5000 }
  ]
};

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function freshSettings() { const s = clone(DEFAULTS); s.anchorDate = todayISO(); return s; }

const KEY = 'jatah.v1';
const clone = o => JSON.parse(JSON.stringify(o));
let db = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      const settings = Object.assign(freshSettings(), d.settings || {});
      if (!settings.anchorDate) settings.anchorDate = todayISO();
      return { settings, txs: Array.isArray(d.txs) ? d.txs : [] };
    }
  } catch (e) { /* data rusak atau storage diblokir: mulai dari awal */ }
  return { settings: freshSettings(), txs: [] };
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); queueNotifSync(); return true; }
  catch (e) { toast('Gagal menyimpan. Memori HP penuh?', 'err'); return false; }
}
const S = () => db.settings;

/* ================= Foto struk (IndexedDB) ================= */

const idb = {
  _db: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('jatah-foto', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('foto');
      r.onsuccess = () => { this._db = r.result; res(this._db); };
      r.onerror = () => rej(r.error);
    });
  },
  async run(mode, fn) {
    const d = await this.open();
    return new Promise((res, rej) => {
      const tx = d.transaction('foto', mode);
      const out = fn(tx.objectStore('foto'));
      tx.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
      tx.onerror = () => rej(tx.error);
    });
  },
  put(k, v) { return this.run('readwrite', s => s.put(v, k)); },
  get(k) { return this.run('readonly', s => s.get(k)); },
  del(k) { return this.run('readwrite', s => s.delete(k)); },
  clear() { return this.run('readwrite', s => s.clear()); },
  async all() {
    const d = await this.open();
    return new Promise((res, rej) => {
      const out = {};
      const req = d.transaction('foto').objectStore('foto').openCursor();
      req.onsuccess = () => { const c = req.result; if (c) { out[c.key] = c.value; c.continue(); } else res(out); };
      req.onerror = () => rej(req.error);
    });
  }
};

/* ================= Tanggal & angka ================= */

const pad = n => String(n).padStart(2, '0');
const ds = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ds(d); };
const diffDays = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
const todayS = () => ds(new Date());
const maxS = (a, b) => (a > b ? a : b);
const minS = (a, b) => (a < b ? a : b);
const fmtShort = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' });
const fmtLong = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' });
const dShort = s => fmtShort.format(pd(s));
const dLong = s => fmtLong.format(pd(s));
const fmtNum = n => Math.round(n).toLocaleString('id-ID');
const rp = n => (n < 0 ? '−Rp' : 'Rp') + fmtNum(Math.abs(n));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function payday(y, m) {
  const last = new Date(y, m + 1, 0).getDate();
  return new Date(y, m, Math.min(S().paydayDay, last));
}
function periodOf(s) {
  const d = pd(s);
  let y = d.getFullYear(), m = d.getMonth();
  let st = payday(y, m);
  if (d < st) { m -= 1; if (m < 0) { m = 11; y -= 1; } st = payday(y, m); }
  let ny = y, nm = m + 1;
  if (nm > 11) { nm = 0; ny += 1; }
  return { start: ds(st), end: addDays(ds(payday(ny, nm)), -1) };
}
function shiftPeriod(p, n) {
  let q = p;
  for (let i = 0; i < Math.abs(n); i++) q = periodOf(n > 0 ? addDays(q.end, 1) : addDays(q.start, -1));
  return q;
}

/* ================= Perhitungan ================= */

function planFor(p) { return clone(S().overrides[p.start] || S().template); }
function txIn(a, b) { return db.txs.filter(t => t.date >= a && t.date <= b); }
const sum = (arr, f = x => x) => arr.reduce((a, x) => a + f(x), 0);

function compute(today = todayS(), p = periodOf(today)) {
  const st = S();
  const s = maxS(p.start, st.anchorDate), e = p.end;
  const plan = planFor(p);
  const tetap = new Set(plan.filter(x => x.type === 'tetap').map(x => x.cat));
  const txs = txIn(s, e);
  const spent = {};
  let masuk = 0, keluar = 0, gajiIn = false;
  for (const t of txs) {
    if (t.type === 'keluar') { spent[t.cat] = (spent[t.cat] || 0) + t.amount; keluar += t.amount; }
    else { masuk += t.amount; if (t.cat === 'Gaji') gajiIn = true; }
  }
  const saldo = st.anchorBalance + sum(db.txs.filter(t => t.date >= st.anchorDate), t => (t.type === 'masuk' ? t.amount : -t.amount));
  const totalDays = Math.max(0, diffDays(s, e) + 1);
  const ref = maxS(today, s);
  const daysLeft = ref > e ? 0 : diffDays(ref, e) + 1;
  const reserved = sum(plan.filter(x => x.type === 'tetap'), x => Math.max(0, x.amount - (spent[x.cat] || 0)));
  const isFlex = t => t.type === 'keluar' && !tetap.has(t.cat);
  const flexToday = sum(txs.filter(t => t.date === today && isFlex(t)), t => t.amount);
  const allowance = daysLeft ? (saldo + flexToday - reserved) / daysLeft : 0;
  const leftToday = allowance - flexToday;
  const flexPlan = sum(plan.filter(x => x.type !== 'tetap'), x => x.amount);
  const targetDay = totalDays ? flexPlan / totalDays : 0;

  // Minggu per 7 hari dari awal periode; sisa 1-2 hari digabung ke minggu terakhir.
  const weeks = [];
  for (let a = s; a <= e; ) { const b = minS(addDays(a, 6), e); weeks.push([a, b]); a = addDays(b, 1); }
  if (weeks.length > 1) {
    const last = weeks[weeks.length - 1];
    if (diffDays(last[0], last[1]) + 1 <= 2) { weeks.pop(); weeks[weeks.length - 1][1] = last[1]; }
  }
  const wk = weeks.map(([a, b]) => {
    const days = diffDays(a, b) + 1;
    return { a, b, days, budget: days * targetDay, used: sum(txs.filter(t => t.date >= a && t.date <= b && isFlex(t)), t => t.amount), current: today >= a && today <= b };
  });

  let status;
  const needGaji = today >= p.start && p.start >= st.anchorDate && !gajiIn;
  if (saldo < 0) status = { t: 'SALDO MINUS', cls: 'bad', msg: 'Saldo minus. Cek lagi catatanmu, mungkin ada yang salah ketik.' };
  else if (needGaji) status = { t: 'BELUM GAJIAN', cls: 'warn', msg: 'Catat gaji dulu supaya jatah harian periode ini terhitung.' };
  else if (leftToday < 0) status = { t: 'LEWAT JATAH', cls: 'warn', msg: 'Jatah hari ini sudah terlewati. Jatah hari berikutnya otomatis turun sedikit.' };
  else if (allowance >= targetDay * 0.98) status = { t: 'AMAN', cls: 'ok', msg: 'Sesuai rencana. Pertahankan.' };
  else if (allowance >= targetDay * 0.7) status = { t: 'KETAT', cls: 'warn', msg: 'Jatah di bawah rencana. Kurangi rokok dan jajan dulu.' };
  else status = { t: 'BAHAYA', cls: 'bad', msg: 'Utamakan makan dan transport kerja. Cari tambahan dana, jangan pinjol.' };

  return {
    p, s, e, plan, spent, masuk, keluar, saldo, totalDays, daysLeft, reserved, flexToday, allowance, leftToday,
    targetDay, weeks: wk, status, beforeStart: today < s, needGaji
  };
}

/* ================= Tampilan umum ================= */

const $ = s => document.querySelector(s);
const view = $('#view');
const sheet = $('#sheet');
const sheetBody = $('#sheetBody');
const TABS = ['home', 'history', 'budget', 'settings'];
const state = { tab: 'home', histOff: 0, budOff: 0, budDraft: null };
let F = null; // isi form catat
let sheetOpen = false;
const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

// Setiap pindah halaman dicatat di riwayat browser, jadi tombol kembali HP mundur ke halaman sebelumnya.
// Saat pindah halaman, kerangka (skeleton) tampil sebentar lalu diganti isi aslinya.
const SKELETON_MS = 320;
let skelTimer = null;
function go(tab, opts = {}, push = true) {
  const prevTab = state.tab, prevSub = state.sub || null;
  const from = TABS.indexOf(prevTab), to = TABS.indexOf(tab);
  const sub = 'sub' in opts ? opts.sub : null;
  if (tab !== 'budget') state.budDraft = null;
  Object.assign(state, opts, { tab, sub });
  try {
    // 'replace' dipakai saat menu diketuk ketika form terbuka: entri form diganti halaman baru.
    if (push === 'replace') history.replaceState({ tab, sub }, '');
    else if (push && (tab !== prevTab || sub !== prevSub)) history.pushState({ tab, sub }, '');
  } catch (e) { /* abaikan */ }
  renderChrome();
  showSkeleton(tab, sub);
  let dir = null;
  if (from !== to) dir = to > from ? 'slide-r' : 'slide-l';
  else if (sub !== prevSub) dir = sub ? 'slide-r' : 'slide-l';
  if (dir && !reduceMotion()) {
    view.classList.remove('slide-l', 'slide-r', 'fade-in');
    void view.offsetWidth; // ulang animasi
    view.classList.add(dir);
  }
  window.scrollTo(0, 0);
}
function showSkeleton(tab, sub) {
  clearTimeout(skelTimer);
  view.innerHTML = skeletonHtml(tab, sub);
  skelTimer = setTimeout(() => {
    skelTimer = null;
    render();
    if (!reduceMotion()) {
      view.classList.remove('slide-l', 'slide-r', 'fade-in');
      void view.offsetWidth;
      view.classList.add('fade-in');
    }
  }, reduceMotion() ? 0 : SKELETON_MS);
}
function skeletonHtml(tab, sub) {
  const ln = (w, h = 14) => `<div class="skel" style="width:${w};height:${h}px"></div>`;
  const card = (inner, cls = '') => `<div class="skel-card ${cls}">${inner}</div>`;
  const nav = `<div class="skel-row">${ln('52px', 48)}${ln('45%', 18)}${ln('52px', 48)}</div>`;
  const stat = card(ln('55%', 12) + ln('75%', 22));
  let html = '';
  if (tab === 'home') {
    html = card(`<div class="skel-row">${ln('84px', 84)}<div class="skel-col">${ln('30%', 12)}${ln('90%')}${ln('70%')}</div></div>`)
      + card(ln('40%', 12) + ln('65%', 44) + ln('55%'))
      + `<div class="grid2">${stat}${stat}${stat}${stat}</div>`
      + card(ln('35%', 18) + `<div class="grid2">${ln('100%', 64)}${ln('100%', 64)}${ln('100%', 64)}${ln('100%', 64)}</div>`);
  } else if (tab === 'history') {
    html = nav + `<div class="grid2">${stat}${stat}</div>` + ln('100%', 48)
      + ln('45%', 14) + Array.from({ length: 5 }, () => ln('100%', 58)).join('');
  } else if (tab === 'budget') {
    html = nav + card(ln('35%', 18) + Array.from({ length: 5 }, () => `<div class="skel-col">${ln('60%')}${ln('100%', 16)}</div>`).join(''));
  } else if (sub) {
    html = `<div class="skel-row">${ln('48px', 48)}${ln('50%', 20)}</div>` + card(Array.from({ length: 4 }, () => ln('35%', 12) + ln('100%', 48)).join(''));
  } else {
    html = ln('30%', 22) + card(Array.from({ length: 4 }, () => `<div class="skel-row">${ln('40px', 40)}<div class="skel-col">${ln('55%')}${ln('80%', 12)}</div></div>`).join(''));
  }
  return `<div class="skeleton" role="status" aria-label="Memuat halaman">${html}</div>`;
}
function renderChrome() {
  document.querySelectorAll('.tabs button[data-tab]').forEach(b => {
    const on = b.dataset.tab === state.tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  moveIndicator();
  const p = periodOf(todayS());
  $('#periodLabel').innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>${dShort(maxS(p.start, S().anchorDate))} – ${dShort(p.end)}`;
}
function render() {
  clearTimeout(skelTimer);
  skelTimer = null;
  renderChrome();
  ({ home: renderHome, history: renderHistory, budget: renderBudget, settings: renderSettings })[state.tab]();
}

// Kotak kuning di menu bawah yang bergeser ke menu aktif.
function moveIndicator() {
  const ind = $('.tab-ind'), b = document.querySelector('.tabs button.on');
  if (!ind || !b) return;
  ind.style.width = b.offsetWidth + 'px';
  ind.style.height = b.offsetHeight + 'px';
  ind.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop}px)`;
  ind.style.opacity = '1';
}
// Tinggi menu bawah dipakai modal supaya berhenti tepat di atas menu.
function setNavHeight() {
  const nav = $('.tabs');
  if (nav) document.documentElement.style.setProperty('--nav-h', nav.offsetHeight + 'px');
}
window.addEventListener('resize', () => { moveIndicator(); setNavHeight(); });

/* ---------- Pop-up notifikasi (tengah layar) ---------- */

const POP = {
  ok: { title: 'Berhasil', mood: 'happy' },
  err: { title: 'Gagal', mood: 'shocked' },
  del: { title: 'Dihapus', mood: 'hello' },
  undo: { title: 'Dibatalkan', mood: 'happy' },
  info: { title: 'Info', mood: 'hello' }
};
let popTimer, popHideTimer, popAfter = null;
// type: 'ok' (berhasil), 'err' (gagal), 'del' (hapus), 'undo' (dikembalikan), 'info'.
// action: { label, fn } mis. tombol Batal. after: dijalankan saat pop-up ditutup.
function toast(msg, type = 'ok', action, after) {
  const el = $('#pop');
  const kind = POP[type] ? type : 'info';
  const dur = action ? 5000 : kind === 'err' ? 4000 : 2600;
  clearTimeout(popTimer);
  clearTimeout(popHideTimer);
  popAfter = after || null;
  el.innerHTML = `<div class="pop-backdrop" data-pop="close"></div>
    <div class="pop-card t-${kind}" role="${kind === 'err' ? 'alertdialog' : 'status'}" aria-live="polite" aria-labelledby="popTitle">
      <div class="pop-scene">${popScene(kind)}</div>
      <h3 id="popTitle">${POP[kind].title}</h3>
      <p>${esc(msg)}</p>
      <div class="pop-actions">
        ${action ? `<button class="btn" data-pop="action">${esc(action.label)}</button>` : ''}
        <button class="btn ${kind === 'err' ? 'danger' : 'primary'}" data-pop="close">Oke</button>
      </div>
    </div>`;
  el.hidden = false;
  el.classList.remove('hide', 'show');
  void el.offsetWidth; // ulang animasi kalau pop-up sebelumnya masih tampil
  el.classList.add('show');
  el.onclick = e => {
    const b = e.target.closest('[data-pop]');
    if (!b) return;
    hideToast();
    if (b.dataset.pop === 'action' && action) action.fn();
  };
  popTimer = setTimeout(hideToast, dur);
}

// Adegan kecil Dompi untuk tiap jenis pop-up (viewBox 240x140).
function popScene(kind) {
  const m = POP[kind].mood;
  const at = (mood, x, y, size) => `<svg class="dompi" x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 120 120" overflow="visible">${dompiInner(mood, { coin: false })}</svg>`;
  const open = `<svg class="scene scene-${kind} mood-${m}" style="--dc:${MOODS[m].color};--dc2:${MOODS[m].dark}" viewBox="0 0 240 140" aria-hidden="true">`;
  if (kind === 'del' || kind === 'undo') {
    // Dompi membuang (atau mengambil kembali) kertas dari tong sampah.
    return open + at(m, 4, 24, 108)
      + '<g class="ball-x"><g class="ball-y"><g class="ball"><circle class="paper" cx="103" cy="70" r="8"/><path class="crease" d="M98 67 l5 3 l4 -4 M99 74 l5 -3"/></g></g></g>'
      + '<g class="bin"><path class="bin-body" d="M168 67 H218 L212 124 H174 Z"/><path class="crease" d="M184 77 L185 115 M193 77 V115 M202 77 L201 115"/>'
      + '<g class="lid"><rect class="bin-lid" x="163" y="57" width="60" height="9" rx="3"/><rect class="bin-lid" x="186" y="51" width="14" height="7" rx="2"/></g></g>'
      + '</svg>';
  }
  if (kind === 'ok') {
    // Koin jatuh masuk ke Dompi, lalu bintang berkilau.
    const star = (x, y, k) => `<g transform="translate(${x} ${y})"><path class="spark s${k}" d="M0 -9 L2.5 -2.5 L9 0 L2.5 2.5 L0 9 L-2.5 2.5 L-9 0 L-2.5 -2.5 Z"/></g>`;
    return open + star(52, 46, 1) + star(190, 40, 2) + star(62, 112, 3) + star(182, 106, 4)
      + at(m, 65, 22, 110)
      + '<g class="coin-drop"><circle class="coin" cx="120" cy="30" r="12"/><text x="120" y="34.5" text-anchor="middle">Rp</text></g>'
      + '</svg>';
  }
  if (kind === 'err') {
    // Dompi kaget menggeleng, tanda silang muncul.
    return open + at(m, 60, 24, 110)
      + '<g transform="translate(184 36)"><g class="xb"><circle class="xb-c" r="17"/><path class="xb-x" d="M-6.5 -6.5 L6.5 6.5 M6.5 -6.5 L-6.5 6.5"/></g></g>'
      + '<g transform="translate(46 40)"><g class="xb xb2"><path class="xb-q" d="M0 -10 V3 M0 9 V10"/></g></g>'
      + '</svg>';
  }
  // info: Dompi melambai dengan balon bertanda i.
  return open + at(m, 36, 24, 110)
    + '<g class="ib"><path class="ib-tail" d="M168 54 L156 70 L180 58 Z"/><rect class="ib-r" x="158" y="16" width="64" height="44" rx="12"/>'
    + '<circle class="ib-i" cx="190" cy="28" r="3.6"/><rect class="ib-i" x="187" y="35" width="6" height="17" rx="2"/></g>'
    + '</svg>';
}
function hideToast() {
  const el = $('#pop');
  clearTimeout(popTimer);
  if (el.hidden || el.classList.contains('hide')) return;
  // 'show' dibiarkan supaya adegan Dompi tetap di posisi akhirnya selama pop-up memudar.
  el.classList.add('hide');
  const after = popAfter;
  popAfter = null;
  popHideTimer = setTimeout(() => { el.hidden = true; el.classList.remove('hide'); if (after) after(); }, reduceMotion() ? 0 : 300);
}
const popOpen = () => !$('#pop').hidden;

/* ---------- Modal dari bawah ---------- */

function openForm(id, preset) {
  initForm(id, preset);
  sheetMode = 'form';
  renderAdd();
  showSheet();
}
function showSheet() {
  setAddButton(sheetMode === 'form');
  if (sheetOpen) return;
  sheetOpen = true;
  sheet.hidden = false;
  setNavHeight();
  document.body.classList.add('no-scroll');
  try { history.pushState({ sheet: 1 }, ''); } catch (e) { /* abaikan */ }
  void sheet.offsetWidth;
  sheet.classList.add('open');
  setTimeout(() => $('.sheet-panel').focus({ preventScroll: true }), 60);
}
function closeSheet(fromBack = false) {
  if (!sheetOpen) return;
  sheetOpen = false;
  sheet.classList.remove('open');
  setAddButton(false);
  $('.sheet-panel').style.transform = '';
  document.body.classList.remove('no-scroll');
  clearDraft();
  if (!fromBack && history.state && history.state.sheet) { skipPop = true; try { history.back(); } catch (e) { skipPop = false; } }
  setTimeout(() => { if (!sheetOpen) { sheet.hidden = true; sheetBody.innerHTML = ''; F = null; } }, reduceMotion() ? 0 : 380);
}
function setAddButton(open) {
  const b = $('.tabs button.add');
  b.classList.toggle('open', open);
  b.setAttribute('aria-label', open ? 'Tutup form catat' : 'Catat baru');
  b.setAttribute('aria-expanded', String(open));
}
// Tombol kembali HP menutup modal, bukan keluar aplikasi.
let skipPop = false;
window.addEventListener('popstate', e => {
  if (skipPop) { skipPop = false; return; }
  // Kamera terbuka: tombol kembali menutup kamera, form tetap terbuka.
  if (!$('#cam').hidden) { closeCamera(); try { history.pushState({ sheet: 1 }, ''); } catch (err) { /* abaikan */ } return; }
  if (sheetOpen) { closeSheet(true); return; }
  const st = e.state;
  if (!st || st.root) {
    // Sudah di halaman paling awal: tombol kembali berikutnya baru keluar aplikasi.
    if (state.tab !== 'home' || state.sub) go('home', {}, false);
    toast('Tekan kembali sekali lagi untuk keluar', 'info');
    return;
  }
  if (st.sheet) return;
  go(st.tab || 'home', { sub: st.sub || null }, false);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if (popOpen()) hideToast();
  else if (!$('#cam').hidden) closeCamera();
  else closeSheet();
});

// Geser pegangan modal ke bawah untuk menutup.
(() => {
  const panel = $('.sheet-panel'), grab = $('.sheet-grab');
  let y0 = null, dy = 0;
  grab.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    y0 = e.clientY; dy = 0;
    panel.classList.add('dragging');
    grab.setPointerCapture(e.pointerId);
  });
  grab.addEventListener('pointermove', e => {
    if (y0 === null) return;
    dy = Math.max(0, e.clientY - y0);
    panel.style.transform = `translateY(${dy}px)`;
  });
  const end = () => {
    if (y0 === null) return;
    y0 = null;
    panel.classList.remove('dragging');
    if (dy > 110) closeSheet(); else panel.style.transform = '';
  };
  grab.addEventListener('pointerup', end);
  grab.addEventListener('pointercancel', end);
})();

function bar(used, plan) {
  const pct = plan > 0 ? Math.min(100, (used / plan) * 100) : (used > 0 ? 100 : 0);
  const cls = used > plan ? 'over' : pct >= 85 ? 'near' : '';
  return `<div class="bar ${cls}" role="img" aria-label="Terpakai ${Math.round(pct)} persen"><i style="width:${pct.toFixed(0)}%"></i></div>`;
}
function stat(label, value, neg, hint) {
  return `<div class="card stat"><div class="label">${label}</div><div class="v ${neg ? 'neg' : ''}">${value}</div>${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
}
function txRow(t, showDate) {
  const inc = t.type === 'masuk';
  const sub = [t.note, showDate ? dShort(t.date) : ''].filter(Boolean).join(' · ');
  return `<button class="row" data-act="edit" data-id="${t.id}">
    <i class="dot" style="background:${COLORS[t.cat] || '#fff'}"></i>
    <span class="mid"><b>${esc(t.cat)}${t.photo ? '<em class="tag">STRUK</em>' : ''}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span>
    <span class="amt ${inc ? 'in' : ''}">${inc ? '+' : '−'}${rp(t.amount)}</span>
  </button>`;
}
function weekBlock(w) {
  const left = w.budget - w.used;
  return `<div class="wk ${w.current ? 'current' : ''}">
    <div class="wk-top"><b>${dShort(w.a)} – ${dShort(w.b)}</b><span>${rp(w.used)} / ${rp(w.budget)}</span></div>
    ${bar(w.used, w.budget)}
    <div class="hint">${left >= 0 ? 'Sisa ' + rp(left) : 'Lebih ' + rp(-left)}</div>
  </div>`;
}
function periodNav(key, p) {
  return `<div class="pnav">
    <button class="btn" data-act="pshift" data-k="${key}" data-n="-1" aria-label="Periode sebelumnya">‹</button>
    <b>${dShort(p.start)} – ${dShort(p.end)} ${p.end.slice(0, 4)}</b>
    <button class="btn" data-act="pshift" data-k="${key}" data-n="1" aria-label="Periode berikutnya">›</button>
  </div>`;
}
const byNewest = (a, b) => b.date.localeCompare(a.date) || (b.created || 0) - (a.created || 0);

/* ================= Beranda ================= */

function renderHome() {
  const t = todayS(), c = compute(t);
  const todays = db.txs.filter(x => x.date === t).sort(byNewest);
  const wk = c.weeks.find(w => w.current) || (c.beforeStart ? c.weeks[0] : null);
  view.innerHTML = `
    ${!S().configured ? `<button class="card banner" data-act="goSettings">Selamat datang! Ketuk di sini untuk mengisi gaji, tanggal gajian, dan saldo sekarang. Atau scan QR setup dari laptop.</button>` : ''}
    ${mascotHtml(c)}
    ${c.beforeStart ? `<div class="card banner info">Pencatatan mulai ${dLong(c.s)}. Angka di bawah adalah rencana jatah harianmu.</div>` : ''}
    <section class="card hero">
      <div class="label">Sisa jatah hari ini</div>
      <div class="big ${c.leftToday < 0 ? 'neg' : ''}">${rp(c.leftToday)}</div>
      <div class="sub">Jatah ${rp(c.allowance)}/hari · terpakai ${rp(c.flexToday)}</div>
      <span class="badge ${c.status.cls}">${c.status.t}</span>
      <p class="hint">${c.status.msg}</p>
    </section>
    ${c.needGaji ? `<button class="card banner" data-act="addGaji">Sudah gajian? Ketuk untuk mencatat gaji, lalu bayar pos tetap (kos, tabungan, pulsa).</button>` : ''}
    <div class="grid2">
      ${stat('Saldo sekarang', rp(c.saldo), c.saldo < 0)}
      ${stat('Hari tersisa', c.daysLeft + ' hari', false, 'sampai ' + dShort(c.e))}
      ${stat('Disisihkan', rp(c.reserved), false, 'pos tetap belum dipakai')}
      ${stat('Rencana per hari', rp(c.targetDay))}
    </div>
    <section class="card">
      <h2>Catat cepat</h2>
      <div class="quick">${S().quick.map((q, i) => `
        <button class="btn" data-act="quick" data-i="${i}" style="background:${COLORS[q.cat] || '#fff'}">
          <span>${esc(q.label)}</span><small>${rp(q.amount)}</small>
        </button>`).join('')}
      </div>
      <p class="hint">Sekali ketuk langsung tercatat hari ini. Tombolnya bisa diubah di Setelan.</p>
    </section>
    ${wk ? `<section class="card"><h2>Minggu ini</h2>${weekBlock(wk)}</section>` : ''}
    <section class="card">
      <h2>Hari ini</h2>
      ${todays.length ? `<div class="list">${todays.map(x => txRow(x)).join('')}</div>` : '<p class="muted">Belum ada catatan hari ini.</p>'}
    </section>`;
}

/* ---------- Dompi: karakter dompet yang ikut merasakan kondisi keuanganmu ---------- */

const MOODS = {
  hello: { color: '#7BE495', dark: '#4FCB72', tips: () => ['Halo, aku Dompi! Atur gaji dan saldomu dulu, yuk.', 'Ketuk kotak biru di atas untuk mulai.'] },
  happy: { color: '#7BE495', dark: '#4FCB72', tips: c => [
    `Mantap! Masih ada ${rp(Math.max(0, c.leftToday))} untuk hari ini.`,
    'Sisa jatah hari ini bisa jadi tabungan, lho.',
    'Bawa botol minum dari kos, hemat 3-5rb sekali beli.',
    'Catat tiap malam, cukup 2 menit.'] },
  worried: { color: '#FFC266', dark: '#FF9F1C', tips: () => [
    'Jatahmu mulai tipis. Rem jajan dulu, ya.',
    'Coba kurangi rokok hari ini.',
    'Makan di warteg lebih hemat daripada pesan antar.'] },
  shocked: { color: '#FFC266', dark: '#FF9F1C', tips: () => [
    'Waduh, jatah hari ini sudah kelewatan!',
    'Tenang, jatah hari berikutnya otomatis menyesuaikan.',
    'Besok coba lebih hemat sedikit, ya.'] },
  sad: { color: '#FF9C94', dark: '#FF6B5E', tips: () => [
    'Uangnya mepet. Utamakan makan dan ongkos kerja dulu.',
    'Jangan pinjol, ya. Lebih baik minta tolong keluarga atau teman.',
    'Cek lagi catatanmu, siapa tahu ada yang salah ketik.'] },
  sleepy: { color: '#9EDCFF', dark: '#5CC8FF', tips: () => [
    'Zzz... sudah gajian? Catat gajinya dulu, ya.',
    'Habis gajian, langsung sisihkan kos dan tabungan.'] }
};
function moodOf(c) {
  if (!S().configured) return 'hello';
  return { 'AMAN': 'happy', 'KETAT': 'worried', 'LEWAT JATAH': 'shocked', 'BELUM GAJIAN': 'sleepy' }[c.status.t] || 'sad';
}
function dompiInner(m, opts = {}) {
  const eyesOpen = '<ellipse class="d-eye" cx="47" cy="70" rx="4.5" ry="6"/><ellipse class="d-eye" cx="73" cy="70" rx="4.5" ry="6"/>';
  const brows = '<path class="d-line" d="M40 61 L52 57 M80 61 L68 57"/>';
  const eyes = {
    hello: eyesOpen,
    happy: '<path class="d-line" d="M41 71 Q47 63 53 71 M67 71 Q73 63 79 71"/>',
    worried: eyesOpen + brows,
    shocked: '<circle class="d-eye" cx="47" cy="69" r="7"/><circle class="d-eye" cx="73" cy="69" r="7"/><circle class="d-shine" cx="49.5" cy="66.5" r="2.2"/><circle class="d-shine" cx="75.5" cy="66.5" r="2.2"/>',
    sad: eyesOpen + brows,
    sleepy: '<path class="d-line" d="M41 71 H53 M67 71 H79"/>'
  }[m];
  const mouth = {
    hello: '<path class="d-line" d="M50 82 Q60 91 70 82"/>',
    happy: '<path class="d-line d-fill" d="M49 81 Q60 95 71 81 Z"/>',
    worried: '<path class="d-line" d="M50 87 Q55 82 60 86 Q65 90 70 85"/>',
    shocked: '<ellipse class="d-mouth" cx="60" cy="87" rx="5" ry="6.5"/>',
    sad: '<path class="d-line" d="M50 90 Q60 80 70 90"/>',
    sleepy: '<path class="d-line" d="M55 86 Q60 89 65 86"/>'
  }[m];
  const coin = opts.coin !== false && (m === 'happy' || m === 'hello')
    ? '<g class="d-coin"><circle class="d-coin-c" cx="60" cy="22" r="13"/><text x="60" y="26.5" text-anchor="middle">Rp</text></g>' : '';
  const extra = {
    worried: '<path class="d-sweat" d="M100 40 Q106 50 100 54 Q94 50 100 40 Z"/>',
    shocked: '<path class="d-sweat" d="M100 40 Q106 50 100 54 Q94 50 100 40 Z"/>',
    sad: '<path class="d-tear" d="M47 78 Q51 85 47 88 Q43 85 47 78 Z"/>',
    sleepy: '<text class="d-z" x="98" y="36">z</text><text class="d-z d-z2" x="106" y="24">Z</text>'
  }[m] || '';
  return `<ellipse class="d-shadow" cx="60" cy="112" rx="30" ry="5"/>
    <g class="d-body">
      ${coin}
      <path class="d-limb" d="M46 100 v8 M74 100 v8"/>
      <path class="d-limb d-arm-l" d="M20 74 Q8 70 10 60"/>
      <path class="d-limb d-arm-r" d="M100 74 Q112 70 110 60"/>
      <rect class="d-main" x="18" y="34" width="84" height="68" rx="14"/>
      <path class="d-flap" d="M18 52 Q18 34 34 34 H86 Q102 34 102 52 V56 H18 Z"/>
      <rect class="d-clasp" x="90" y="48" width="18" height="14" rx="4"/>
      <circle class="d-cheek" cx="36" cy="81" r="5"/><circle class="d-cheek" cx="84" cy="81" r="5"/>
      ${eyes}${mouth}${extra}
    </g>`;
}
function dompiSvg(m) {
  return `<svg class="dompi" viewBox="0 0 120 120" aria-hidden="true">${dompiInner(m)}</svg>`;
}
function mascotHtml(c) {
  const m = moodOf(c), tips = MOODS[m].tips(c);
  return `<section class="card mascot mood-${m}" style="--dc:${MOODS[m].color};--dc2:${MOODS[m].dark}">
    <button class="mascot-btn" data-act="mascot" aria-label="Ketuk Dompi untuk tips lain">${dompiSvg(m)}</button>
    <div class="bubble"><b>DOMPI</b><p id="mascotMsg">${esc(tips[(state.tipI || 0) % tips.length])}</p></div>
  </section>`;
}

/* ================= Catat / ubah ================= */

function initForm(id, preset = {}) {
  const t = id && db.txs.find(x => x.id === id);
  F = t ? { ...t, newPhoto: null, removePhoto: false }
        : { id: null, type: 'keluar', amount: 0, cat: 'Makan', note: '', date: todayS(), photo: false, newPhoto: null, removePhoto: false, ...preset };
  F.ocr = null;
}

function renderAdd() {
  if (!F) initForm();
  const cats = F.type === 'keluar' ? KELUAR : MASUK;
  if (!cats.includes(F.cat)) F.cat = cats[0];
  const hasPhoto = F.newPhoto || (F.photo && !F.removePhoto);
  $('#sheetTitle').textContent = F.id ? 'Ubah catatan' : 'Catat baru';
  sheetBody.innerHTML = `
    <section class="card">
      <div class="seg">
        <button data-act="ftype" data-v="keluar" class="${F.type === 'keluar' ? 'on' : ''}" aria-pressed="${F.type === 'keluar'}">Keluar</button>
        <button data-act="ftype" data-v="masuk" class="${F.type === 'masuk' ? 'on' : ''}" aria-pressed="${F.type === 'masuk'}">Masuk</button>
      </div>
      <label class="field"><span>Nominal</span>
        <div class="prefix"><input id="fAmount" class="amount-input" inputmode="numeric" autocomplete="off" placeholder="0" value="${F.amount ? fmtNum(F.amount) : ''}"></div>
      </label>
      <div class="field"><span>Kategori</span>
        <div class="chips">${cats.map(c => `<button class="chip ${F.cat === c ? 'on' : ''}" data-act="fcat" data-v="${esc(c)}" style="--sel:${COLORS[c]}" aria-pressed="${F.cat === c}">${esc(c)}</button>`).join('')}</div>
      </div>
      <label class="field"><span>Keterangan</span><input id="fNote" maxlength="80" value="${esc(F.note)}" placeholder="mis. warteg nasi + tempe"></label>
      <label class="field"><span>Tanggal</span><input id="fDate" type="date" value="${F.date}" required></label>
    </section>
    <section class="card">
      <h2>Struk</h2>
      <div class="grid2">
        <button class="btn pink" data-act="camOpen">Foto struk</button>
        <label class="btn" for="picIn">Pilih gambar</label>
      </div>
      <input id="camIn" type="file" accept="image/*" capture="environment" hidden>
      <input id="picIn" type="file" accept="image/*" hidden>
      <p class="hint">Bisa juga screenshot struk digital (Grab, marketplace). Total dan tanggal akan terisi otomatis, cek lagi sebelum simpan.</p>
      <div id="ocrBox" class="ocr-box">${ocrHtml()}</div>
      <div id="photoBox" class="photo" ${hasPhoto ? '' : 'hidden'}>
        <img id="photoImg" alt="Foto struk">
        <button class="btn sm block" data-act="fphotoDel" style="margin-top:10px">Hapus foto</button>
      </div>
    </section>
    <div class="sheet-foot">
      <button class="btn primary block big-btn" data-act="fsave">Simpan</button>
      ${F.id ? `<div class="grid2"><button class="btn" data-act="fcancel">Batal</button><button class="btn danger" data-act="fdel">Hapus</button></div>` : ''}
    </div>`;

  const amt = $('#fAmount');
  amt.addEventListener('input', () => {
    const digits = amt.value.replace(/\D/g, '').slice(0, 10);
    F.amount = Number(digits) || 0;
    amt.value = digits ? fmtNum(F.amount) : '';
  });
  $('#fNote').addEventListener('input', e => { F.note = e.target.value; });
  $('#fDate').addEventListener('change', e => { if (e.target.value) F.date = e.target.value; });
  for (const id of ['camIn', 'picIn']) {
    const inp = $('#' + id);
    inp.addEventListener('click', saveDraft); // jaga-jaga kalau halaman ditutup Android saat galeri/kamera terbuka
    inp.addEventListener('change', e => { handlePhoto(e.target.files[0]); e.target.value = ''; });
  }
  if (hasPhoto) showPhoto();
}

async function showPhoto() {
  const box = $('#photoBox'), img = $('#photoImg');
  if (!box) return;
  let blob = F.newPhoto;
  if (!blob && F.photo && !F.removePhoto) { try { blob = await idb.get(F.id); } catch (e) { blob = null; } }
  if (!blob) { box.hidden = true; return; }
  if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
  img.dataset.url = URL.createObjectURL(blob);
  img.src = img.dataset.url;
  box.hidden = false;
}

function ocrHtml() {
  const o = F && F.ocr;
  if (!o) return '';
  if (o.st === 'loading') {
    const reading = o.stage === 'read';
    return `<div class="note">${reading ? `Membaca struk... ${Math.round(o.p * 100)}%` : 'Menyiapkan pembaca struk... (pertama kali butuh internet, tunggu sebentar)'}</div>${bar(reading ? o.p : 0.05, 1)}`;
  }
  if (o.st === 'err') return `<div class="note err">${esc(o.msg)}</div>`;
  const r = o.r;
  const picks = (r.candidates || []).filter(n => n !== F.amount).slice(0, 6);
  const pickHtml = picks.length ? `<div class="hint" style="margin-top:4px">Bukan angka itu? Ketuk angka yang benar:</div>
    <div class="chips">${picks.map(n => `<button class="chip" data-act="fpick" data-v="${n}">${rp(n)}</button>`).join('')}</div>` : '';
  if (!r.total) return `<div class="note err">Total belum ketemu. Isi nominal manual${picks.length ? ' atau ketuk angka di bawah' : ''}.</div>${pickHtml}`;
  const info = [r.date ? 'tanggal ' + dShort(r.date) : '', r.store ? 'toko ' + r.store : ''].filter(Boolean).join(', ');
  return `<div class="note good">Nominal terisi <b>${rp(r.total)}</b>${r.checked ? ' (cocok dengan tunai − kembalian)' : ''}${info ? '. Juga ' + esc(info) : ''}. Cek lagi, lalu Simpan.</div>${pickHtml}`;
}
function updOcr() { const b = $('#ocrBox'); if (b) b.innerHTML = ocrHtml(); }
function flashAmount() {
  sheetBody.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  const a = $('#fAmount');
  if (!a) return;
  a.classList.remove('flash');
  void a.offsetWidth;
  a.classList.add('flash');
}

async function handlePhoto(file) {
  if (!file || !F) return;
  clearDraft();
  const form = F;
  try { form.newPhoto = await compressPhoto(file); form.removePhoto = false; }
  catch (e) { toast('Gambar tidak bisa dibuka. Coba foto ulang.', 'err'); return; }
  if (F !== form) return;
  showPhoto();
  form.ocr = { st: 'loading', stage: 'prep', p: 0 };
  updOcr();
  try {
    const r = await readReceipt(file, (stage, p) => { form.ocr = { st: 'loading', stage, p }; if (F === form) updOcr(); });
    form.ocr = { st: 'done', r };
    if (r.total) form.amount = r.total;
    if (r.date) form.date = r.date;
    if (r.store && !form.note) form.note = r.store;
    if (form.type === 'keluar' && r.cat) form.cat = r.cat;
  } catch (e) {
    form.ocr = { st: 'err', msg: navigator.onLine
      ? 'Struk gagal dibaca. Isi nominal manual, fotonya tetap tersimpan.'
      : 'Pembaca struk perlu internet sekali untuk diunduh. Isi manual dulu, fotonya tetap tersimpan.' };
  }
  if (F === form && sheetOpen) {
    renderAdd();
    if (form.ocr.st === 'done' && form.ocr.r.total) flashAmount();
  }
}

/* ---------- Draf form (kalau halaman sempat ditutup Android) ---------- */

const DRAFT_KEY = 'jatah.draft';
function saveDraft() {
  if (!F) return;
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ t: Date.now(), f: { id: F.id, type: F.type, amount: F.amount, cat: F.cat, note: F.note, date: F.date } }));
  } catch (e) { /* abaikan */ }
}
function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* abaikan */ } }
function restoreDraft() {
  let d = null;
  try { d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); } catch (e) { d = null; }
  clearDraft();
  if (!d || !d.f || Date.now() - d.t > 15 * 60 * 1000) return;
  const editId = d.f.id && db.txs.some(x => x.id === d.f.id) ? d.f.id : null;
  openForm(editId);
  Object.assign(F, { type: d.f.type, amount: d.f.amount, cat: d.f.cat, note: d.f.note || '', date: d.f.date || todayS() });
  renderAdd();
  toast('Isian form dipulihkan. Halaman sempat tertutup, silakan pilih fotonya lagi.', 'info');
}

/* ---------- Kamera di dalam aplikasi ---------- */

let camStream = null;
async function openCamera() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { saveDraft(); $('#camIn').click(); return; }
  try {
    camStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false
    });
  } catch (e) {
    toast(e && e.name === 'NotAllowedError'
      ? 'Izin kamera ditolak. Izinkan kamera untuk aplikasi ini, atau pakai tombol Pilih gambar.'
      : 'Kamera tidak bisa dibuka. Pakai tombol Pilih gambar.', 'err');
    return;
  }
  const video = $('#camVideo');
  video.srcObject = camStream;
  $('#cam').hidden = false;
  try { await video.play(); } catch (e) { /* abaikan */ }
}
function closeCamera() {
  if (camStream) camStream.getTracks().forEach(t => t.stop());
  camStream = null;
  $('#camVideo').srcObject = null;
  $('#cam').hidden = true;
}
async function shootCamera() {
  const v = $('#camVideo');
  if (!v.videoWidth) { toast('Kamera belum siap, coba lagi.', 'err'); return; }
  const cv = document.createElement('canvas');
  cv.width = v.videoWidth;
  cv.height = v.videoHeight;
  cv.getContext('2d').drawImage(v, 0, 0);
  closeCamera();
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.92));
  if (blob) handlePhoto(blob);
}
$('#cam').addEventListener('click', e => {
  const b = e.target.closest('[data-cam]');
  if (!b) return;
  if (b.dataset.cam === 'cancel') closeCamera();
  else if (b.dataset.cam === 'shot') shootCamera();
  else if (b.dataset.cam === 'gallery') { closeCamera(); saveDraft(); const p = $('#picIn'); if (p) p.click(); }
});

async function saveForm() {
  if (!(F.amount > 0)) { toast('Isi nominal dulu', 'err', null, () => { const a = $('#fAmount'); if (a) a.focus(); }); return; }
  if (!F.date) { toast('Isi tanggal dulu', 'err'); return; }
  const isNew = !F.id;
  const id = F.id || uid();
  const tx = { id, type: F.type, cat: F.cat, amount: F.amount, note: F.note.trim(), date: F.date, created: F.created || Date.now(), photo: false };
  try {
    if (F.newPhoto) { await idb.put(id, F.newPhoto); tx.photo = true; }
    else if (F.photo && !F.removePhoto) tx.photo = true;
    else if (F.photo && F.removePhoto) await idb.del(id);
  } catch (e) { toast('Foto gagal disimpan, catatan tetap tersimpan', 'err'); }
  const before = compute();
  const i = db.txs.findIndex(x => x.id === id);
  if (i >= 0) db.txs[i] = tx; else db.txs.push(tx);
  if (!save()) return;
  if (tx.type === 'keluar') checkBoros(before);
  closeSheet();
  render();
  toast(isNew ? `${tx.cat} ${rp(tx.amount)} tersimpan` : 'Catatan diperbarui', 'ok');
}

async function deleteTx(id) {
  const t = db.txs.find(x => x.id === id);
  if (!t) return;
  db.txs = db.txs.filter(x => x.id !== id);
  save();
  let photo = null;
  if (t.photo) { try { photo = await idb.get(id); await idb.del(id); } catch (e) { /* abaikan */ } }
  closeSheet();
  render();
  toast(`${t.cat} ${rp(t.amount)} dihapus`, 'del', { label: 'Batal', fn: async () => {
    db.txs.push(t); save();
    if (photo) { try { await idb.put(id, photo); } catch (e) { /* abaikan */ } }
    render();
    toast('Catatan dikembalikan', 'undo');
  } });
}

/* ================= Baca struk (OCR) ================= */

let tessLoading = null;
function loadTesseract() {
  if (window.Tesseract) return Promise.resolve();
  if (!tessLoading) {
    tessLoading = new Promise((res, rej) => {
      const sc = document.createElement('script');
      sc.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
      sc.onload = res;
      sc.onerror = () => { tessLoading = null; sc.remove(); rej(new Error('gagal memuat')); };
      document.head.appendChild(sc);
    });
  }
  return tessLoading;
}

async function toCanvas(file, maxSide) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k);
  cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close && bmp.close();
  return cv;
}
async function compressPhoto(file) {
  const cv = await toCanvas(file, 1000);
  return new Promise((res, rej) => cv.toBlob(b => (b ? res(b) : rej(new Error('toBlob'))), 'image/jpeg', 0.6));
}

// Ubah foto jadi hitam-putih tegas dengan ambang lokal (Bradley), tahan bayangan dan kertas thermal pudar.
function binarize(cv) {
  const w = cv.width, h = cv.height, ctx = cv.getContext('2d');
  const img = ctx.getImageData(0, 0, w, h), px = img.data;
  const gray = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  const integral = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let row = 0;
    for (let x = 1; x <= w; x++) {
      row += gray[(y - 1) * w + (x - 1)];
      integral[y * (w + 1) + x] = integral[(y - 1) * (w + 1) + x] + row;
    }
  }
  const r = Math.max(8, Math.round(w / 32)), t = 0.15;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
      const area = (x1 - x0) * (y1 - y0);
      const s = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0];
      const v = gray[y * w + x] * area <= s * (1 - t) ? 0 : 255;
      const k = (y * w + x) * 4;
      px[k] = px[k + 1] = px[k + 2] = v;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

async function prepForOcr(file) {
  const bmp = await createImageBitmap(file);
  // Perbesar struk kecil (screenshot) dan kecilkan foto besar supaya tulisan ±30px tingginya.
  const k = Math.min(2.5, Math.max(1600 / bmp.width, Math.min(1, 2400 / Math.max(bmp.width, bmp.height))));
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k);
  cv.height = Math.round(bmp.height * k);
  const ctx = cv.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
  bmp.close && bmp.close();
  return binarize(cv);
}

// Satu pembaca dipakai ulang selama aplikasi terbuka, ditutup setelah 90 detik tidak dipakai.
let tessWorker = null, tessIdle = null, ocrProgress = null;
function getWorker() {
  if (!tessWorker) {
    tessWorker = loadTesseract()
      .then(() => Tesseract.createWorker('ind', 1, {
        logger: m => { if (ocrProgress) ocrProgress(m.status === 'recognizing text' ? 'read' : 'prep', m.progress || 0); }
      }))
      .catch(e => { tessWorker = null; throw e; });
  }
  return tessWorker;
}
async function readReceipt(file, onProgress) {
  ocrProgress = onProgress;
  clearTimeout(tessIdle);
  try {
    const [worker, cv] = await Promise.all([getWorker(), prepForOcr(file)]);
    const { data } = await worker.recognize(cv);
    return parseReceipt(data.text || '');
  } finally {
    ocrProgress = null;
    tessIdle = setTimeout(async () => {
      const w = tessWorker;
      tessWorker = null;
      if (w) { try { (await w).terminate(); } catch (e) { /* abaikan */ } }
    }, 90000);
  }
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
const CAT_WORDS = {
  'Rokok': /\b(ROKOK|SAMPOERNA|GUDANG\s*GARAM|GG\s*FILTER|DJARUM|SURYA|MARLBORO|DUNHILL|MAGNUM|KRETEK|SIGNATURE|MILD)\b/g,
  'Kebutuhan mandi': /\b(SABUN|SAMPO|SHAMPO|SHAMPOO|PASTA\s*GIGI|PEPSODENT|CLOSE\s*UP|LIFEBUOY|LUX|GIV|NUVO|SUNSILK|CLEAR|PANTENE|REXONA|DEODORAN|PARFUM|COLOGNE|DETERJEN|RINSO|SO\s*KLIN|DAIA|SIKAT\s*GIGI|TISU|TISSUE)\b/g,
  'Pulsa': /\b(PULSA|KUOTA|PAKET\s*DATA|TELKOMSEL|INDOSAT|IM3|XL|AXIS|SMARTFREN|BY\.U)\b/g,
  'Transport': /\b(GRAB|GOJEK|GORIDE|GO-RIDE|GRABBIKE|MAXIM|BENSIN|PERTALITE|PERTAMAX|SPBU|PARKIR|TOL)\b/g,
  'Makan': /\b(NASI|AYAM|MIE|MI\s|ROTI|AQUA|AIR\s*MINERAL|TEH|KOPI|SUSU|BAKSO|SATE|MAKAN|MINUM|SNACK|INDOMIE|TELUR|BERAS|GORENGAN|BISKUIT)\b/g
};

function parseNumber(str) {
  // Rupiah dikelompokkan per 3 digit, jadi 2 digit di belakang pemisah pasti sen (,00): buang.
  const s = str.replace(/[^\d.,]/g, '').replace(/[.,]\d{2}$/, '');
  const n = Number(s.replace(/[.,]/g, ''));
  return Number.isFinite(n) ? n : 0;
}
function numbersIn(line) {
  // Rapikan salah baca umum: "32. 900" -> "32.900", huruf O di antara angka -> 0.
  line = line.replace(/(\d)[.,]\s+(\d{3})\b/g, '$1.$2').replace(/(?<=\d[\d.,oO]*)[oO]/g, '0');
  return (line.match(/\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{2})?|\d{3,9}/g) || []).map(parseNumber).filter(n => n >= 100);
}

function parseReceipt(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const U = lines.map(l => l.toUpperCase());
  const skip = /SUB\s*-?\s*TOTAL|KEMBALI|TUNAI|CASH|DISKON|DISC|HEMAT|POTONGAN|ITEM|QTY|PPN|DPP|PAJAK|POIN|POINT|NPWP|TELP|NO\.|KARTU|DEBIT/;
  const tiers = [/GRAND\s*TOTAL/, /TOTAL\s*(BELANJA|BAYAR|HARGA|PEMBAYARAN)/, /\bTOTAL\b/, /JUMLAH|HARUS\s*DIBAYAR|TAGIHAN|DIBAYAR|AMOUNT/];
  let total = 0;
  for (const re of tiers) {
    const vals = [];
    U.forEach((l, i) => {
      if (!re.test(l) || skip.test(l)) return;
      let nums = numbersIn(l);
      if (!nums.length && U[i + 1] && !skip.test(U[i + 1])) nums = numbersIn(U[i + 1]);
      if (nums.length) vals.push(nums[nums.length - 1]);
    });
    if (vals.length) { total = Math.max(...vals); break; }
  }
  if (!total) {
    const sub = U.findIndex(l => /SUB\s*-?\s*TOTAL/.test(l));
    if (sub >= 0) { const n = numbersIn(U[sub]); if (n.length) total = n[n.length - 1]; }
  }
  if (!total) {
    const all = U.filter(l => !skip.test(l)).flatMap(numbersIn).filter(n => n < 5000000);
    if (all.length) total = Math.max(...all);
  }
  if (total >= 10000000) total = 0;

  // Cek silang: total seharusnya = tunai - kembalian. Harga di Indonesia hampir selalu kelipatan 100.
  const valOf = re => {
    for (let i = 0; i < U.length; i++) {
      if (!re.test(U[i])) continue;
      let n = numbersIn(U[i]);
      if (!n.length && U[i + 1]) n = numbersIn(U[i + 1]);
      if (n.length) return n[n.length - 1];
    }
    return 0;
  };
  const tunai = valOf(/TUNAI|CASH/), kembali = valOf(/KEMBALI/);
  const diff = tunai && kembali && tunai > kembali ? tunai - kembali : 0;
  let checked = false;
  if (diff) {
    if (!total) total = diff;
    else if (total === diff) checked = true;
    else if (total % 100 !== 0 && diff % 100 === 0) { total = diff; checked = true; }
  }
  // Salah baca 1 digit (32.906 padahal 32.900): ambil angka kelipatan 100 yang sangat dekat di struk.
  if (total && total % 100 !== 0) {
    const near = [...new Set(U.flatMap(numbersIn))].find(n => n % 100 === 0 && Math.abs(n - total) <= total * 0.01);
    if (near) total = near;
  }
  const candidates = [...new Set(U.flatMap(numbersIn))].filter(n => n >= 500 && n < 10000000 && n !== total && !(n >= 2020 && n <= 2035)).sort((a, b) => b - a);

  let date = null;
  const joined = U.join(' ');
  let m = joined.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})\b/);
  if (m) date = mkDate(m[1], m[2], m[3]);
  if (!date && (m = joined.match(/\b(\d{1,2})\s*[-\s]?(JAN|FEB|MAR|APR|MEI|MAY|JUN|JUL|AGU|AGT|AUG|SEP|OKT|OCT|NOV|DES|DEC)[A-Z]*\s*[-\s]?(\d{2,4})\b/))) {
    date = mkDate(m[1], MONTHS[m[2].toLowerCase()], m[3]);
  }
  if (!date && (m = joined.match(/\b(20\d{2})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/))) date = mkDate(m[3], m[2], m[1]);

  const storeLine = lines.find(l => (l.match(/[A-Za-z]/g) || []).length >= 3 && !/\d{4,}/.test(l));
  const store = storeLine ? storeLine.replace(/[^\w\s&.\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30) : '';

  let cat = null, best = 0;
  for (const [k, re] of Object.entries(CAT_WORDS)) {
    const n = (joined.match(re) || []).length;
    if (n > best) { best = n; cat = k; }
  }
  return { total, checked, candidates: [total, ...candidates].filter(Boolean).slice(0, 8), date, store, cat: cat || 'Lain-lain', text };
}
function mkDate(d, mo, y) {
  d = Number(d); mo = Number(mo); y = Number(y);
  if (y < 100) y += 2000;
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2020 && y <= 2100)) return null;
  const s = `${y}-${pad(mo)}-${pad(d)}`;
  return ds(pd(s)) === s ? s : null;
}

/* ================= Riwayat ================= */

function renderHistory() {
  const p = shiftPeriod(periodOf(todayS()), state.histOff);
  const txs = txIn(p.start, p.end).sort(byNewest);
  const masuk = sum(txs.filter(t => t.type === 'masuk'), t => t.amount);
  const keluar = sum(txs.filter(t => t.type === 'keluar'), t => t.amount);
  state.histPeriod = p;
  const groups = {};
  for (const t of txs) (groups[t.date] = groups[t.date] || []).push(t);
  view.innerHTML = `
    ${periodNav('histOff', p)}
    <div class="grid2">${stat('Masuk', rp(masuk))}${stat('Keluar', rp(keluar))}</div>
    <button class="btn block" data-act="pdfHist">Ekspor PDF periode ini</button>
    ${txs.length ? Object.entries(groups).map(([d, list]) => `
      <section>
        <h3 class="day"><span>${dLong(d)}</span><span>${rp(sum(list.filter(t => t.type === 'keluar'), t => t.amount))}</span></h3>
        <div class="list">${list.map(t => txRow(t)).join('')}</div>
      </section>`).join('') : '<div class="card"><p class="muted">Belum ada catatan di periode ini.</p></div>'}`;
}

/* ================= Anggaran ================= */

function renderBudget() {
  const today = todayS();
  const p = shiftPeriod(periodOf(today), state.budOff);
  const ref = today < p.start ? p.start : today > p.end ? p.end : today;
  const c = compute(ref, p);
  const editing = !!state.budDraft;
  const plan = editing ? state.budDraft : c.plan;
  const planned = new Set(plan.map(x => x.cat));
  const extra = Object.keys(c.spent).filter(k => !planned.has(k));
  const totalPlan = sum(plan, x => x.amount);
  const custom = !!S().overrides[p.start];
  const savings = sum(db.txs.filter(t => t.type === 'keluar' && t.cat === 'Tabungan'), t => t.amount);

  const rowView = x => {
    const used = c.spent[x.cat] || 0, left = x.amount - used;
    return `<div class="brow">
      <div class="brow-top"><span><i class="dot" style="background:${COLORS[x.cat] || '#fff'}"></i> <b>${esc(x.cat)}</b><em class="tag ${x.type === 'tetap' ? '' : 'alt'}">${x.type === 'tetap' ? 'DISISIHKAN' : 'HARIAN'}</em></span>
      <span>${rp(used)} / ${rp(x.amount)}</span></div>
      ${bar(used, x.amount)}
      <div class="hint">${left >= 0 ? 'Sisa ' + rp(left) : 'Lebih ' + rp(-left)}</div>
    </div>`;
  };
  const rowEdit = (x, i) => `<div class="brow">
      <div class="brow-top"><span><i class="dot" style="background:${COLORS[x.cat] || '#fff'}"></i> <b>${esc(x.cat)}</b></span>
      <button class="btn sm" data-act="bdel" data-i="${i}" aria-label="Hapus ${esc(x.cat)}">Hapus</button></div>
      <div class="brow-edit">
        <div class="prefix"><input inputmode="numeric" data-bi="${i}" value="${fmtNum(x.amount)}" aria-label="Rencana ${esc(x.cat)}"></div>
        <select data-bt="${i}" aria-label="Jenis pos ${esc(x.cat)}">
          <option value="harian" ${x.type !== 'tetap' ? 'selected' : ''}>Harian</option>
          <option value="tetap" ${x.type === 'tetap' ? 'selected' : ''}>Disisihkan</option>
        </select>
      </div>
    </div>`;
  const addable = KELUAR.filter(k => !planned.has(k));

  view.innerHTML = `
    ${periodNav('budOff', p)}
    <section class="card">
      <h2>Per kategori</h2>
      ${editing ? plan.map(rowEdit).join('') : plan.map(rowView).join('')}
      ${!editing && extra.length ? extra.map(k => rowView({ cat: k, amount: 0, type: 'harian' })).join('') : ''}
      ${editing && addable.length ? `<div class="brow-edit" style="margin-top:12px">
        <select id="bAddCat" aria-label="Kategori baru">${addable.map(k => `<option>${esc(k)}</option>`).join('')}</select>
        <button class="btn sm" data-act="badd">Tambah</button></div>` : ''}
      <div class="totals">
        <div><span>Total rencana</span><b>${rp(totalPlan)}</b></div>
        ${!editing ? `<div><span>Terpakai</span><b>${rp(c.keluar)}</b></div><div><span>Pemasukan periode ini</span><b>${rp(c.masuk)}</b></div>` : ''}
        ${!custom || editing ? `<div><span>Gaji − total rencana</span><b class="${S().salary - totalPlan < 0 ? 'neg' : ''}">${rp(S().salary - totalPlan)}</b></div>` : ''}
      </div>
      <p class="hint"><b>Disisihkan</b> = uang dipisah dulu (kos, tabungan). <b>Harian</b> = dibagi rata jadi jatah harian dan mingguan.</p>
      ${editing ? `
        <div class="stack" style="margin-top:14px">
          <button class="btn primary block" data-act="bsave" data-mode="period">Simpan untuk periode ini</button>
          <button class="btn block" data-act="bsave" data-mode="default">Simpan & pakai untuk periode berikutnya</button>
          <button class="btn block" data-act="bcancel">Batal</button>
        </div>` : `
        <div class="grid2" style="margin-top:14px">
          <button class="btn" data-act="bedit">Ubah rencana</button>
          ${custom ? `<button class="btn" data-act="breset">Pakai default</button>` : '<span></span>'}
        </div>`}
    </section>
    ${!editing ? `
    <section class="card">
      <h2>Jatah mingguan</h2>
      <p class="hint" style="margin:-6px 0 12px">Pos harian saja. Rencana ${rp(c.targetDay)} per hari.</p>
      ${c.weeks.map(weekBlock).join('') || '<p class="muted">Periode ini sebelum tanggal mulai pencatatan.</p>'}
    </section>
    <section class="card">
      <h2>Dana darurat</h2>
      <div class="brow-top"><span>Total tabungan</span><span>${rp(savings)} / ${rp(S().savingsTarget)}</span></div>
      ${bar(savings, S().savingsTarget)}
      <p class="hint">Terisi dari catatan kategori Tabungan. Target bisa diubah di Setelan.</p>
    </section>` : ''}`;

  if (editing) {
    view.querySelectorAll('[data-bi]').forEach(inp => inp.addEventListener('input', () => {
      const d = inp.value.replace(/\D/g, '').slice(0, 10);
      state.budDraft[inp.dataset.bi].amount = Number(d) || 0;
      inp.value = d ? fmtNum(Number(d)) : '';
    }));
    view.querySelectorAll('[data-bt]').forEach(sel => sel.addEventListener('change', () => {
      state.budDraft[sel.dataset.bt].type = sel.value;
    }));
  }
  state.budPeriod = p;
}

/* ================= Setelan ================= */

let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (state.tab === 'settings') render(); });

const SETTINGS_MENU = [
  { id: 'keuangan', title: 'Keuangan', desc: 'Gaji, tanggal gajian, saldo awal, target tabungan', color: 'var(--green)',
    icon: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M15 14.5h3"/>' },
  { id: 'notif', title: 'Notifikasi', desc: 'Jatah pagi, pengingat malam, peringatan boros, gajian', color: 'var(--yellow)',
    icon: '<path d="M6 16v-5a6 6 0 0112 0v5l2 2H4z"/><path d="M10 21h4"/>' },
  { id: 'tombol', title: 'Tombol catat cepat', desc: 'Ubah tombol sekali ketuk di Beranda', color: 'var(--orange)',
    icon: '<path d="M13 3L4 14h7l-1 7 9-11h-7z"/>' },
  { id: 'data', title: 'Data & backup', desc: 'Ekspor PDF & Excel, backup, pulihkan, hapus data', color: 'var(--blue)',
    icon: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>' },
  { id: 'pasang', title: 'Pasang di HP', desc: 'Cara memasang aplikasi di layar utama', color: 'var(--pink)',
    icon: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>' }
];
const CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>';
const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';

function renderSettings() {
  const st = S();
  const item = SETTINGS_MENU.find(m => m.id === state.sub);
  if (!item) {
    view.innerHTML = `
      ${installEvt ? `<button class="btn primary block big-btn" data-act="install">Pasang di HP</button>` : ''}
      <h2 style="margin:0">Setelan</h2>
      <nav class="card menu" aria-label="Menu setelan">${SETTINGS_MENU.map(m => `
        <button class="menu-item" data-act="sub" data-v="${m.id}">
          <span class="menu-ic" style="background:${m.color}"><svg viewBox="0 0 24 24" aria-hidden="true">${m.icon}</svg></span>
          <span class="menu-text"><b>${m.title}</b><span>${m.desc}</span></span>
          <span class="chev">${CHEV}</span>
        </button>`).join('')}
      </nav>`;
    return;
  }
  const head = `<div class="subhead"><button class="btn back" data-act="back" aria-label="Kembali ke Setelan">${BACK}</button><h2>${item.title}</h2></div>`;
  let body = '';
  if (item.id === 'keuangan') body = `
    <section class="card">
      <label class="field" style="margin-top:0"><span>Gaji per bulan</span><div class="prefix"><input id="sSalary" inputmode="numeric" value="${fmtNum(st.salary)}"></div></label>
      <label class="field"><span>Tanggal gajian (1-28)</span><input id="sPayday" type="number" inputmode="numeric" min="1" max="28" value="${st.paydayDay}"></label>
      <label class="field"><span>Saldo awal</span><div class="prefix"><input id="sBal" inputmode="numeric" value="${fmtNum(st.anchorBalance)}"></div></label>
      <label class="field"><span>Saldo awal per tanggal</span><input id="sAnchor" type="date" value="${st.anchorDate}"></label>
      <label class="field"><span>Target dana darurat</span><div class="prefix"><input id="sTarget" inputmode="numeric" value="${fmtNum(st.savingsTarget)}"></div></label>
      <p class="hint">Saldo sekarang = saldo awal + semua pemasukan − semua pengeluaran sejak tanggal itu.</p>
      <button class="btn primary block" data-act="ssave" style="margin-top:14px">Simpan</button>
    </section>`;
  if (item.id === 'tombol') body = `
    <section class="card">
      <div class="stack">${st.quick.map((q, i) => `
        <div class="qedit">
          <input class="full" data-qf="label" data-i="${i}" value="${esc(q.label)}" maxlength="24" aria-label="Nama tombol">
          <select class="full" data-qf="cat" data-i="${i}" aria-label="Kategori">${KELUAR.map(k => `<option ${k === q.cat ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
          <div class="prefix"><input data-qf="amount" data-i="${i}" inputmode="numeric" value="${fmtNum(q.amount)}" aria-label="Nominal"></div>
          <button class="btn sm" data-act="qdel" data-i="${i}">Hapus</button>
        </div>`).join('')}
      </div>
      <div class="grid2" style="margin-top:14px">
        <button class="btn" data-act="qadd" ${st.quick.length >= 8 ? 'disabled' : ''}>Tambah</button>
        <button class="btn primary" data-act="qsave">Simpan</button>
      </div>
    </section>`;
  if (item.id === 'data') body = `
    <section class="card">
      <p class="hint" style="margin:0 0 12px">Data hanya tersimpan di HP ini. Backup seminggu sekali supaya aman kalau HP rusak atau data browser terhapus.</p>
      <div class="stack">
        <button class="btn primary" data-act="pdf">Ekspor ke PDF (periode ini)</button>
        <button class="btn" data-act="csv">Ekspor ke Excel (CSV)</button>
        <button class="btn" data-act="backup">Backup tanpa foto</button>
        <button class="btn" data-act="backupFoto">Backup + foto struk</button>
        <label class="btn" for="restoreIn">Pulihkan dari backup</label>
        <input id="restoreIn" type="file" accept="application/json,.json" hidden>
        <button class="btn danger" data-act="wipe">Hapus semua data</button>
      </div>
    </section>`;
  if (item.id === 'notif') {
    const np = NP();
    body = `
    <section class="card" id="notifBox"><div class="skel" style="height:44px;width:100%"></div></section>
    <section class="card">
      <h3 style="margin:0 0 4px">Yang diingatkan</h3>
      <div class="checks">${NOTIF_KINDS.map(k => `
        <label class="check"><input type="checkbox" data-np="${k.id}" ${np[k.id] ? 'checked' : ''}>
          <span><b>${k.title}</b><span>${k.desc}</span></span></label>`).join('')}
      </div>
      <p class="hint">Jam pengingat bisa telat beberapa menit. Isi pesan dihitung di HP ini dari catatanmu.</p>
    </section>`;
  }
  if (item.id === 'pasang') body = `
    <section class="card">
      <p style="margin:0">Android (Chrome): menu ⋮ → <b>Tambahkan ke layar utama</b> / <b>Instal aplikasi</b>.</p>
      <p style="margin-top:10px">iPhone (Safari): tombol Bagikan → <b>Tambah ke Layar Utama</b>.</p>
      <p class="hint">Setelah terpasang, aplikasi tetap jalan tanpa internet.</p>
    </section>`;
  view.innerHTML = head + body;
  view.querySelectorAll('input[inputmode="numeric"]:not([type="number"])').forEach(inp => inp.addEventListener('input', () => {
    const d = inp.value.replace(/\D/g, '').slice(0, 10);
    inp.value = d ? fmtNum(Number(d)) : '';
  }));
  view.querySelectorAll('[data-np]').forEach(inp => inp.addEventListener('change', () => {
    NP()[inp.dataset.np] = inp.checked; save();
  }));
  if (item.id === 'notif') fillNotifBox();
  const ri = $('#restoreIn');
  if (ri) ri.addEventListener('change', e => { restore(e.target.files[0]); e.target.value = ''; });
}
const numVal = el => Number(String(el.value).replace(/\D/g, '')) || 0;

function readQuickInputs() {
  return S().quick.map((q, i) => ({
    label: (view.querySelector(`[data-qf="label"][data-i="${i}"]`).value.trim() || q.label).slice(0, 24),
    cat: view.querySelector(`[data-qf="cat"][data-i="${i}"]`).value,
    amount: numVal(view.querySelector(`[data-qf="amount"][data-i="${i}"]`))
  }));
}

function download(name, content, type) {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });

/* ---------- Laporan PDF dengan kop dan Dompi ---------- */

const fmtFull = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
const dFull = s => fmtFull.format(pd(s));
const rpPdf = n => (n < 0 ? '-Rp' : 'Rp') + fmtNum(Math.abs(n));
function loadScript(src) {
  return new Promise((res, rej) => {
    const sc = document.createElement('script');
    sc.src = src;
    sc.onload = res;
    sc.onerror = () => { sc.remove(); rej(new Error('gagal memuat ' + src)); };
    document.head.appendChild(sc);
  });
}
let pdfLoading = null;
function loadPdfLib() {
  if (window.jspdf && window.jspdf.jsPDF && window.jspdf.jsPDF.API.autoTable) return Promise.resolve();
  if (!pdfLoading) {
    pdfLoading = loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')
      .then(() => loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js'))
      .catch(e => { pdfLoading = null; throw e; });
  }
  return pdfLoading;
}
async function imgData(url) { return blobToDataURL(await (await fetch(url)).blob()); }

async function buildPdf(p) {
  await loadPdfLib();
  const today = todayS();
  const ref = today < p.start ? p.start : today > p.end ? p.end : today;
  const plan = compute(ref, p).plan;
  const txs = txIn(p.start, p.end).sort((a, b) => a.date.localeCompare(b.date) || (a.created || 0) - (b.created || 0));
  const masuk = sum(txs.filter(t => t.type === 'masuk'), t => t.amount);
  const keluar = sum(txs.filter(t => t.type === 'keluar'), t => t.amount);
  const planTotal = sum(plan, x => x.amount);
  const over = planTotal > 0 && keluar > planTotal;
  const [happy, sad] = await Promise.all([
    imgData('icons/dompi-happy.png').catch(() => null),
    imgData('icons/dompi-sad.png').catch(() => null)
  ]);

  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const W = 210, H = 297, M = 15, INK = [17, 17, 17];

  // Kop
  doc.setFillColor(255, 210, 63);
  doc.rect(0, 0, W, 7, 'F');
  if (happy) doc.addImage(happy, 'PNG', M - 2, 10, 30, 30, 'dompi-senang', 'FAST');
  doc.setTextColor(...INK);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(24); doc.text('DOMPI', M + 31, 22);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11.5); doc.text('Laporan Keuangan Pribadi', M + 31, 29);
  doc.setFontSize(8.5); doc.setTextColor(80); doc.text('Catatan jatah harian, anggaran gajian, dan struk belanja', M + 31, 34);
  doc.setTextColor(...INK); doc.setFontSize(9);
  doc.setFont('helvetica', 'bold'); doc.text('PERIODE', W - M, 19, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`${dFull(p.start)} - ${dFull(p.end)}`, W - M, 24.5, { align: 'right' });
  doc.text(`Dicetak ${dFull(today)}`, W - M, 30, { align: 'right' });
  doc.setDrawColor(...INK);
  doc.setLineWidth(1.2); doc.line(M, 42, W - M, 42);
  doc.setLineWidth(0.35); doc.line(M, 43.8, W - M, 43.8);

  // Ringkasan: tiga kotak bergaya neobrutal
  let y = 52;
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Ringkasan', M, y);
  y += 4;
  const boxes = [['Pemasukan', masuk, [123, 228, 149]], ['Pengeluaran', keluar, [255, 122, 162]], ['Selisih', masuk - keluar, [255, 210, 63]]];
  const bw = (W - 2 * M - 12) / 3;
  boxes.forEach(([label, val, col], i) => {
    const x = M + i * (bw + 6);
    doc.setFillColor(...INK); doc.rect(x + 1.5, y + 1.5, bw, 20, 'F');
    doc.setFillColor(...col); doc.setLineWidth(0.6); doc.rect(x, y, bw, 20, 'FD');
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.text(label.toUpperCase(), x + 4, y + 7);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(14); doc.text(rpPdf(val), x + 4, y + 15.5);
  });
  y += 30;

  // Pesan dari Dompi
  const msg = !planTotal ? 'Terus catat pengeluaranmu setiap hari, ya!'
    : over ? `Pengeluaran periode ini ${rpPdf(keluar - planTotal)} di atas rencana. Periode berikutnya kita rem jajan, ya!`
    : `Kerja bagus! Pengeluaran masih ${rpPdf(planTotal - keluar)} di bawah rencana. Sisanya bisa ditabung.`;
  const pic = over ? sad : happy;
  if (pic) doc.addImage(pic, 'PNG', M - 1, y - 3, 22, 22, over ? 'dompi-sedih' : 'dompi-senang', 'FAST');
  const bx = M + 26, bwid = W - M - bx;
  const lines = doc.splitTextToSize(msg, bwid - 10);
  const bh = Math.max(17, lines.length * 5 + 10);
  doc.setFillColor(255, 244, 214); doc.setLineWidth(0.5);
  doc.triangle(bx + 0.4, y + 5, bx - 4.5, y + 9, bx + 0.4, y + 12, 'FD');
  doc.roundedRect(bx, y, bwid, bh, 3, 3, 'FD');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8.5); doc.text('DOMPI', bx + 5, y + 6);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.text(lines, bx + 5, y + 11.5);
  y += Math.max(bh, 20) + 9;

  const tableStyle = {
    theme: 'grid',
    styles: { font: 'helvetica', fontSize: 9, textColor: INK, lineColor: INK, lineWidth: 0.3, cellPadding: 2.2 },
    headStyles: { fillColor: [255, 210, 63], textColor: INK, fontStyle: 'bold' },
    footStyles: { fillColor: INK, textColor: [255, 210, 63], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [255, 250, 236] },
    margin: { left: M, right: M, bottom: 20 }
  };

  // Tabel per kategori
  const spent = {};
  txs.filter(t => t.type === 'keluar').forEach(t => { spent[t.cat] = (spent[t.cat] || 0) + t.amount; });
  const planMap = Object.fromEntries(plan.map(x => [x.cat, x.amount]));
  const cats = [...new Set([...plan.map(x => x.cat), ...Object.keys(spent)])];
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Per kategori', M, y);
  doc.autoTable({
    ...tableStyle, startY: y + 3,
    head: [['Kategori', 'Rencana', 'Terpakai', 'Sisa']],
    body: cats.map(k => { const pl = planMap[k] || 0, u = spent[k] || 0; return [k, rpPdf(pl), rpPdf(u), rpPdf(pl - u)]; }),
    foot: [['Total', rpPdf(planTotal), rpPdf(keluar), rpPdf(planTotal - keluar)]],
    columnStyles: { 1: { halign: 'right' }, 2: { halign: 'right' }, 3: { halign: 'right' } },
    didParseCell: d => {
      if (d.column.index >= 1) d.cell.styles.halign = 'right';
      if (d.section === 'body' && d.column.index === 3 && String(d.cell.raw).startsWith('-')) d.cell.styles.textColor = [200, 40, 30];
    }
  });
  y = doc.lastAutoTable.finalY + 11;

  // Daftar transaksi
  if (y > H - 45) { doc.addPage(); y = 20; }
  doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.text('Daftar transaksi', M, y);
  doc.autoTable({
    ...tableStyle, startY: y + 3,
    head: [['Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Nominal']],
    body: txs.length
      ? txs.map(t => [`${dShort(t.date)} ${t.date.slice(0, 4)}`, t.type === 'masuk' ? 'Masuk' : 'Keluar', t.cat, t.note || '-', (t.type === 'masuk' ? '+' : '-') + rpPdf(t.amount)])
      : [[{ content: 'Belum ada catatan di periode ini.', colSpan: 5, styles: { halign: 'center' } }]],
    columnStyles: { 0: { cellWidth: 25 }, 1: { cellWidth: 18 }, 4: { halign: 'right', cellWidth: 30 } },
    didParseCell: d => {
      if (d.column.index === 4) d.cell.styles.halign = 'right';
      if (d.section === 'body' && d.column.index === 4 && String(d.cell.raw).startsWith('+')) d.cell.styles.textColor = [11, 107, 44];
    }
  });

  // Kaki halaman
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setDrawColor(...INK); doc.setLineWidth(0.3); doc.line(M, H - 14, W - M, H - 14);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(90);
    doc.text('Dibuat dengan Dompi - catatan keuangan pribadi', M, H - 9);
    doc.text(`Halaman ${i} dari ${n}`, W - M, H - 9, { align: 'right' });
    doc.setTextColor(...INK);
  }
  return doc;
}
async function exportPdf(p) {
  toast('Menyiapkan laporan PDF...', 'info');
  let doc;
  try { doc = await buildPdf(p); }
  catch (e) {
    toast(navigator.onLine ? 'PDF gagal dibuat. Coba lagi.' : 'Pembuat PDF perlu internet sekali untuk diunduh. Coba lagi saat online.', 'err');
    return;
  }
  doc.save(`Dompi-laporan-${p.start}-sd-${p.end}.pdf`);
  toast('Laporan PDF tersimpan di folder Unduhan.', 'ok');
}

function exportCsv() {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Nominal']]
    .concat([...db.txs].sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, t.type === 'masuk' ? 'Masuk' : 'Keluar', t.cat, t.note || '', t.amount]));
  download(`dompi-${todayS()}.csv`, '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
}
async function backup(withPhotos) {
  const out = { app: 'jatah', version: 1, exported: new Date().toISOString(), settings: db.settings, txs: db.txs };
  if (withPhotos) {
    try {
      const all = await idb.all();
      out.photos = {};
      for (const [k, v] of Object.entries(all)) out.photos[k] = await blobToDataURL(v);
    } catch (e) { toast('Foto gagal dibaca, backup tanpa foto', 'err'); }
  }
  download(`dompi-backup-${todayS()}.json`, JSON.stringify(out), 'application/json');
}
async function restore(file) {
  if (!file) return;
  let d;
  try { d = JSON.parse(await file.text()); } catch (e) { toast('File backup tidak bisa dibaca', 'err'); return; }
  if (!d || d.app !== 'jatah' || !Array.isArray(d.txs) || !d.settings) { toast('Ini bukan file backup Dompi', 'err'); return; }
  if (!confirm(`Pulihkan ${d.txs.length} catatan dari backup? Data di HP ini akan diganti.`)) return;
  db = { settings: Object.assign(freshSettings(), d.settings), txs: d.txs };
  save();
  if (d.photos) {
    try {
      await idb.clear();
      for (const [k, url] of Object.entries(d.photos)) await idb.put(k, await (await fetch(url)).blob());
    } catch (e) { toast('Sebagian foto gagal dipulihkan', 'err'); }
  }
  go('home');
  toast('Backup dipulihkan');
}

/* ================= Kalender & hari libur ================= */

// Libur nasional (l) dan cuti bersama (c) menurut SKB 3 Menteri 2026 dan 2027.
// Tanggal Idulfitri/Iduladha bisa digeser pemerintah. Tambahkan tahun 2028 begitu SKB-nya terbit.
const LIBUR = {
  '2026-01-01': ['l', 'Tahun Baru 2026 Masehi'],
  '2026-01-16': ['l', 'Isra Mikraj Nabi Muhammad saw.'],
  '2026-02-16': ['c', 'Tahun Baru Imlek 2577 Kongzili'],
  '2026-02-17': ['l', 'Tahun Baru Imlek 2577 Kongzili'],
  '2026-03-18': ['c', 'Hari Suci Nyepi'],
  '2026-03-19': ['l', 'Hari Suci Nyepi (Tahun Baru Saka 1948)'],
  '2026-03-20': ['c', 'Idulfitri 1447 H'],
  '2026-03-21': ['l', 'Idulfitri 1447 H'],
  '2026-03-22': ['l', 'Idulfitri 1447 H'],
  '2026-03-23': ['c', 'Idulfitri 1447 H'],
  '2026-03-24': ['c', 'Idulfitri 1447 H'],
  '2026-04-03': ['l', 'Wafat Yesus Kristus'],
  '2026-04-05': ['l', 'Kebangkitan Yesus Kristus (Paskah)'],
  '2026-05-01': ['l', 'Hari Buruh Internasional'],
  '2026-05-14': ['l', 'Kenaikan Yesus Kristus'],
  '2026-05-15': ['c', 'Kenaikan Yesus Kristus'],
  '2026-05-27': ['l', 'Iduladha 1447 H'],
  '2026-05-28': ['c', 'Iduladha 1447 H'],
  '2026-05-31': ['l', 'Hari Raya Waisak 2570 BE'],
  '2026-06-01': ['l', 'Hari Lahir Pancasila'],
  '2026-06-16': ['l', 'Tahun Baru Islam 1448 H'],
  '2026-08-17': ['l', 'Proklamasi Kemerdekaan'],
  '2026-08-25': ['l', 'Maulid Nabi Muhammad saw.'],
  '2026-12-24': ['c', 'Natal'],
  '2026-12-25': ['l', 'Natal (Kelahiran Yesus Kristus)'],
  '2027-01-01': ['l', 'Tahun Baru 2027 Masehi'],
  '2027-01-05': ['l', 'Isra Mikraj Nabi Muhammad saw.'],
  '2027-02-05': ['c', 'Tahun Baru Imlek 2578 Kongzili'],
  '2027-02-06': ['l', 'Tahun Baru Imlek 2578 Kongzili'],
  '2027-03-08': ['l', 'Hari Suci Nyepi (Tahun Baru Saka 1949)'],
  '2027-03-09': ['c', 'Idulfitri 1448 H'],
  '2027-03-10': ['l', 'Idulfitri 1448 H'],
  '2027-03-11': ['l', 'Idulfitri 1448 H'],
  '2027-03-12': ['c', 'Idulfitri 1448 H'],
  '2027-03-15': ['c', 'Idulfitri 1448 H'],
  '2027-03-25': ['c', 'Wafat Yesus Kristus'],
  '2027-03-26': ['l', 'Wafat Yesus Kristus'],
  '2027-03-28': ['l', 'Kebangkitan Yesus Kristus (Paskah)'],
  '2027-05-01': ['l', 'Hari Buruh Internasional'],
  '2027-05-06': ['l', 'Kenaikan Yesus Kristus'],
  '2027-05-17': ['l', 'Iduladha 1448 H'],
  '2027-05-18': ['c', 'Iduladha 1448 H'],
  '2027-05-19': ['c', 'Hari Raya Waisak'],
  '2027-05-20': ['l', 'Hari Raya Waisak 2571 BE'],
  '2027-06-01': ['l', 'Hari Lahir Pancasila'],
  '2027-06-06': ['l', 'Tahun Baru Islam 1449 H'],
  '2027-08-15': ['l', 'Maulid Nabi Muhammad saw.'],
  '2027-08-17': ['l', 'Proklamasi Kemerdekaan'],
  '2027-12-24': ['c', 'Natal'],
  '2027-12-25': ['l', 'Natal (Kelahiran Yesus Kristus)'],
  '2027-12-26': ['l', 'Isra Mikraj Nabi Muhammad saw.']
};
const HARI = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
const fmtMonth = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' });
const isWeekend = s => { const w = pd(s).getDay(); return w === 0 || w === 6; };
// Hari kerja = Senin-Jumat selain libur nasional. Cuti bersama tetap dihitung masuk (swasta).
const isWorkday = s => !isWeekend(s) && !(LIBUR[s] && LIBUR[s][0] === 'l');
function workdays(a, b) { let n = 0; for (let d = a; d <= b; d = addDays(d, 1)) if (isWorkday(d)) n++; return n; }

let sheetMode = 'form';
const cal = { month: '', sel: '' };

function openCalendar() {
  const t = todayS();
  cal.month = t.slice(0, 7); cal.sel = t;
  sheetMode = 'cal';
  renderCalendar();
  showSheet();
}

function renderCalendar() {
  $('#sheetTitle').textContent = 'Kalender';
  const t = todayS(), p = periodOf(t);
  const [y, m] = cal.month.split('-').map(Number);
  const first = `${cal.month}-01`, last = ds(new Date(y, m, 0));
  const lead = (pd(first).getDay() + 6) % 7;
  const has = {};
  for (const x of db.txs) if (x.date >= first && x.date <= last) has[x.date] = 1;
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="cal-d empty"></span>';
  for (let d = first; d <= last; d = addDays(d, 1)) {
    const h = LIBUR[d], pay = periodOf(d).start === d;
    const cls = ['cal-d',
      h ? (h[0] === 'l' ? 'libur' : 'cuti') : '', !h && pd(d).getDay() === 0 ? 'minggu' : '',
      pay ? 'gajian' : '', d === t ? 'today' : '', d === cal.sel ? 'sel' : '',
      d >= p.start && d <= p.end ? 'in' : ''].filter(Boolean).join(' ');
    const lbl = [dLong(d), h ? (h[0] === 'l' ? 'libur nasional ' : 'cuti bersama ') + h[1] : '', pay ? 'hari gajian' : ''].filter(Boolean).join(', ');
    cells += `<button class="${cls}" data-act="calSel" data-v="${d}" aria-label="${esc(lbl)}" ${d === cal.sel ? 'aria-pressed="true"' : ''}>
      <b>${Number(d.slice(8))}</b>${pay ? '<i class="cal-pay">GAJI</i>' : has[d] ? '<i class="cal-dot"></i>' : ''}</button>`;
  }

  // Detail tanggal yang dipilih
  const s = cal.sel, h = LIBUR[s];
  const txs = db.txs.filter(x => x.date === s).sort(byNewest);
  const out = sum(txs.filter(x => x.type === 'keluar'), x => x.amount);
  const tags = [
    h ? `<span class="badge ${h[0] === 'l' ? 'bad' : 'warn'}">${h[0] === 'l' ? 'LIBUR NASIONAL' : 'CUTI BERSAMA'}</span> ${esc(h[1])}` : '',
    periodOf(s).start === s ? '<span class="badge ok">GAJIAN</span> Hari gajian' : '',
    !h && isWeekend(s) ? '<span class="badge">AKHIR PEKAN</span>' : ''
  ].filter(Boolean).map(x => `<p class="cal-tag">${x}</p>`).join('');

  // Libur di bulan yang ditampilkan
  const list = Object.keys(LIBUR).filter(d => d >= first && d <= last).sort();
  const kerja = workdays(maxS(t, p.start), p.end);
  const libKerja = Object.keys(LIBUR).filter(d => d >= t && d <= p.end && LIBUR[d][0] === 'l' && !isWeekend(d)).length;

  sheetBody.innerHTML = `
    <div class="cal-head">
      <button class="btn sm" data-act="calNav" data-n="-1" aria-label="Bulan sebelumnya">${BACK}</button>
      <b>${fmtMonth.format(pd(first))}</b>
      <button class="btn sm" data-act="calNav" data-n="1" aria-label="Bulan berikutnya">${CHEV}</button>
    </div>
    <div class="cal-grid" role="group" aria-label="Tanggal ${fmtMonth.format(pd(first))}">
      ${HARI.map((x, i) => `<span class="cal-h ${i === 6 ? 'minggu' : ''}">${x}</span>`).join('')}
      ${cells}
    </div>
    <div class="cal-legend">
      <span><i class="lg libur"></i>Libur nasional</span><span><i class="lg cuti"></i>Cuti bersama</span>
      <span><i class="lg gajian"></i>Gajian</span><span><i class="lg dot"></i>Ada catatan</span>
    </div>
    <section class="cal-detail">
      <h3>${dLong(s)}</h3>
      ${tags}
      ${txs.length ? `<p class="cal-sum">Pengeluaran: <b>${rp(out)}</b></p><div class="list">${txs.map(x => txRow(x)).join('')}</div>`
        : `<p class="muted">Tidak ada catatan di tanggal ini.</p>`}
      <button class="btn block" data-act="calAdd" style="margin-top:12px">Catat di tanggal ini</button>
    </section>
    ${list.length ? `<section class="cal-detail"><h3>Libur ${fmtMonth.format(pd(first))}</h3>
      <div class="cal-list">${list.map(d => `<button class="cal-li" data-act="calSel" data-v="${d}">
        <span class="lg ${LIBUR[d][0] === 'l' ? 'libur' : 'cuti'}"></span><b>${dShort(d)}</b><span>${esc(LIBUR[d][1])}${LIBUR[d][0] === 'c' ? ' (cuti bersama)' : ''}</span></button>`).join('')}</div></section>` : ''}
    <p class="hint">Sampai gajian ${dShort(addDays(p.end, 1))}: <b>${kerja} hari kerja</b> lagi${libKerja ? `, sudah dikurangi ${libKerja} libur nasional` : ''}. Cuti bersama tetap dihitung masuk kerja.</p>`;
}

/* ================= Notifikasi ================= */

// Kunci publik pengirim terjadwal (GitHub Actions). Kunci rahasianya hanya ada di secret repo.
const VAPID_PUBLIC = 'BEDX63mnmyELa95ME3VFJgA1wSCrMrJrrGPAzrgdS_VYqJ2vFwRhELsmsvk-64GfWpiOuAeZCBQG90DP2tu9cw4';
const NOTIF_KINDS = [
  { id: 'pagi', title: 'Jatah pagi', desc: 'Sekitar jam 07.00: jatah hari ini dan sisa saldo' },
  { id: 'malam', title: 'Pengingat catat malam', desc: 'Sekitar jam 20.00: sudah catat pengeluaran hari ini?' },
  { id: 'boros', title: 'Peringatan boros', desc: 'Langsung muncul saat jatah hari ini terlewati atau saldo minus' },
  { id: 'gajian', title: 'Pengingat gajian & kos', desc: 'Sehari sebelum gajian dan pagi hari gajian: sisihkan kos dulu' }
];
const NP = () => {
  const st = S();
  if (!st.notif || typeof st.notif !== 'object') st.notif = {};
  for (const k of NOTIF_KINDS) if (typeof st.notif[k.id] !== 'boolean') st.notif[k.id] = true;
  if (typeof st.notif.endpoint !== 'string') st.notif.endpoint = '';
  return st.notif;
};
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const notifAllowed = () => 'Notification' in window && Notification.permission === 'granted';

// Service worker tidak bisa membaca localStorage, jadi ringkasan jatah 15 hari ke depan
// disalin ke IndexedDB. Pesan pagi/malam disusun dari sini, di HP, tanpa angka dikirim ke server.
function kvPut(key, val) {
  return new Promise(res => {
    let r;
    try { r = indexedDB.open('dompi-notif', 1); } catch (e) { res(); return; }
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => {
      const d = r.result, tx = d.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(val, key);
      tx.oncomplete = tx.onerror = () => { d.close(); res(); };
    };
    r.onerror = () => res();
  });
}
function notifSummary() {
  const t0 = todayS(), days = {};
  for (let i = 0; i < 15; i++) {
    const d = addDays(t0, i), c = compute(d);
    const day = {
      allowance: Math.round(c.allowance), left: Math.round(c.leftToday), saldo: Math.round(c.saldo),
      status: c.status.t, n: db.txs.filter(x => x.date === d).length, end: c.e, daysLeft: c.daysLeft, payday: d === c.p.start
    };
    if (day.payday) day.tetap = c.plan.filter(x => x.type === 'tetap' && x.amount > 0).map(x => [x.cat, x.amount]);
    days[d] = day;
  }
  return { configured: !!S().configured, prefs: Object.assign({}, NP()), made: Date.now(), days };
}
let notifSyncT = null;
function queueNotifSync() {
  clearTimeout(notifSyncT);
  notifSyncT = setTimeout(() => { try { kvPut('summary', notifSummary()); } catch (e) { /* abaikan */ } }, 300);
}

async function showLocalNotif(title, body, tag, url) {
  if (!notifAllowed()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    await reg.showNotification(title, {
      body, tag, renotify: true, lang: 'id',
      icon: 'icons/dompi-icon-192.png', badge: 'icons/dompi-badge-96.png',
      data: { url: url || './' }
    });
    return true;
  } catch (e) { return false; }
}

// Dipanggil sesudah mencatat pengeluaran: beri tahu sekali saat jatah hari ini baru saja terlewati.
function checkBoros(before) {
  if (!NP().boros || !notifAllowed()) return;
  const after = compute();
  if (before.saldo >= 0 && after.saldo < 0) {
    showLocalNotif('Saldo minus', `Saldo sekarang ${rp(after.saldo)}. Cek lagi catatanmu, mungkin ada yang salah ketik.`, 'boros');
  } else if (before.leftToday >= 0 && after.leftToday < 0 && !after.needGaji) {
    const besok = compute(addDays(todayS(), 1));
    showLocalNotif('Jatah hari ini terlewati', `Lewat ${rp(-after.leftToday)}. Jatah besok jadi ${rp(besok.allowance)}. Tahan jajan dan rokok dulu, ya.`, 'boros');
  }
}

const b64uToBytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4)), c => c.charCodeAt(0));
async function getPushSub() {
  if (!pushSupported()) return null;
  try { return await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch (e) { return null; }
}
const subCode = sub => JSON.stringify(sub.toJSON());

async function fillNotifBox() {
  const box = $('#notifBox');
  if (!box) return;
  let html;
  if (!pushSupported()) {
    html = `<p style="margin:0">HP atau browser ini belum mendukung notifikasi.</p>
      <p class="hint">Di iPhone, pasang Dompi ke Layar Utama dulu (iOS 16.4 ke atas), lalu buka dari ikonnya.</p>`;
  } else if (Notification.permission === 'denied') {
    html = `<p style="margin:0"><b>Notifikasi diblokir.</b></p>
      <p class="hint">Buka info aplikasi Dompi (tekan lama ikonnya) → Notifikasi → Izinkan. Lalu kembali ke sini.</p>`;
  } else {
    const sub = await getPushSub();
    if (!$('#notifBox')) return;
    if (!sub || !notifAllowed()) {
      html = `<p style="margin:0 0 12px">Dompi bisa mengingatkan jatah harian, waktu mencatat, dan hari gajian, walaupun aplikasi sedang ditutup.</p>
        <button class="btn primary block" data-act="notifOn">Aktifkan notifikasi</button>`;
    } else {
      html = `<p style="margin:0"><span class="badge ok">AKTIF</span> Notifikasi menyala di HP ini.</p>
        <div class="stack" style="margin-top:12px">
          <button class="btn" data-act="notifTest">Kirim notifikasi uji</button>
        </div>
        <label class="field"><span>Kode pengingat terjadwal</span>
          <textarea id="notifCode" class="code-box" readonly rows="4">${esc(subCode(sub))}</textarea></label>
        <p class="hint">Supaya pengingat pagi & malam bisa datang walau Dompi ditutup, kirim kode ini ke Claude sekali saja. Kode ini hanya alamat kotak notifikasi HP-mu, tanpa data keuangan.</p>
        <div class="grid2" style="margin-top:12px">
          <button class="btn primary" data-act="notifCopy">Salin kode</button>
          ${navigator.share ? '<button class="btn" data-act="notifShare">Bagikan</button>' : '<span></span>'}
        </div>
        <button class="btn danger block" data-act="notifOff" style="margin-top:12px">Matikan notifikasi</button>`;
    }
  }
  box.innerHTML = html;
}

async function notifOn() {
  if (!pushSupported()) return;
  let perm;
  try { perm = await Notification.requestPermission(); } catch (e) { perm = 'denied'; }
  if (perm !== 'granted') { toast('Izin notifikasi tidak diberikan', 'err'); fillNotifBox(); return; }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(VAPID_PUBLIC) }));
    NP().endpoint = sub.endpoint; save();
    await fillNotifBox();
    toast('Notifikasi aktif. Salin kodenya lalu kirim ke Claude.', 'ok');
  } catch (e) {
    toast('Gagal mengaktifkan notifikasi. Pastikan ada internet.', 'err');
  }
}

// Saat dibuka: beri tahu kalau HP mengganti alamat notifikasi (kode lama tidak berlaku lagi).
async function checkPushSub() {
  const np = NP();
  if (!np.endpoint || !pushSupported()) return;
  const sub = notifAllowed() ? await getPushSub() : null;
  if (sub && sub.endpoint === np.endpoint) return;
  const msg = sub ? 'Kode notifikasi HP berubah. Kirim ulang kode di Setelan → Notifikasi.' : 'Notifikasi terputus. Aktifkan lagi di Setelan → Notifikasi.';
  if (sub) { np.endpoint = sub.endpoint; save(); }
  toast(msg, 'info', { label: 'Buka', fn: () => go('settings', { sub: 'notif' }) });
}

/* ================= Aksi ================= */

const ACT = {
  quick(b) {
    const q = S().quick[+b.dataset.i];
    const t = { id: uid(), type: 'keluar', cat: q.cat, amount: q.amount, note: q.label, date: todayS(), created: Date.now(), photo: false };
    const before = compute();
    db.txs.push(t);
    if (!save()) { db.txs.pop(); return; }
    checkBoros(before);
    render();
    toast(`${q.label} ${rp(q.amount)} dicatat`, 'ok', { label: 'Batal', fn: () => {
      db.txs = db.txs.filter(x => x.id !== t.id); save(); render();
      toast(`${q.label} dibatalkan`, 'del');
    } });
  },
  addGaji() { openForm(null, { type: 'masuk', cat: 'Gaji', amount: S().salary, note: 'Gaji' }); },
  edit(b) { openForm(b.dataset.id); },
  ftype(b) { F.type = b.dataset.v; renderAdd(); },
  fcat(b) { F.cat = b.dataset.v; renderAdd(); },
  fsave: () => saveForm(),
  fcancel: () => closeSheet(),
  fdel() { if (confirm('Hapus catatan ini?')) deleteTx(F.id); },
  camOpen: () => openCamera(),
  fpick(b) { F.amount = Number(b.dataset.v) || 0; renderAdd(); flashAmount(); },
  mascot(b) {
    state.tipI = (state.tipI || 0) + 1;
    const c = compute(), tips = MOODS[moodOf(c)].tips(c);
    const msg = $('#mascotMsg');
    if (msg) { msg.textContent = tips[state.tipI % tips.length]; msg.parentNode.classList.remove('say'); void msg.offsetWidth; msg.parentNode.classList.add('say'); }
    const svg = b.querySelector('svg');
    svg.classList.remove('jump'); void svg.getBoundingClientRect(); svg.classList.add('jump');
    setTimeout(() => svg.classList.remove('jump'), 600);
  },
  fphotoDel() { F.newPhoto = null; F.removePhoto = true; F.ocr = null; renderAdd(); },
  pshift(b) { state[b.dataset.k] += Number(b.dataset.n); state.budDraft = null; render(); },
  bedit() { state.budDraft = clone(compute(todayS(), state.budPeriod).plan); render(); },
  bcancel() { state.budDraft = null; render(); },
  bdel(b) { state.budDraft.splice(+b.dataset.i, 1); render(); },
  badd() { state.budDraft.push({ cat: $('#bAddCat').value, amount: 0, type: 'harian' }); render(); },
  bsave(b) {
    const p = state.budPeriod, draft = state.budDraft;
    if (b.dataset.mode === 'default') {
      S().template = draft;
      delete S().overrides[p.start];
    } else {
      S().overrides[p.start] = draft;
    }
    state.budDraft = null;
    save(); render();
    const skipped = b.dataset.mode === 'default' && Object.keys(S().overrides).some(k => k > p.start);
    toast(skipped ? 'Disimpan. Periode yang sudah diubah manual tidak ikut berubah' : 'Rencana disimpan', skipped ? 'info' : 'ok');
  },
  breset() {
    if (!confirm('Kembalikan periode ini ke rencana default?')) return;
    delete S().overrides[state.budPeriod.start]; save(); render();
  },
  ssave() {
    const pay = Math.round(Number($('#sPayday').value));
    if (!(pay >= 1 && pay <= 28)) { toast('Tanggal gajian harus 1 sampai 28', 'err'); return; }
    if (!$('#sAnchor').value) { toast('Isi tanggal saldo awal', 'err'); return; }
    Object.assign(S(), { configured: true, salary: numVal($('#sSalary')), paydayDay: pay, anchorBalance: numVal($('#sBal')), anchorDate: $('#sAnchor').value, savingsTarget: numVal($('#sTarget')) });
    save(); render(); toast('Setelan disimpan');
  },
  qadd() { S().quick = readQuickInputs(); S().quick.push({ label: 'Tombol baru', cat: 'Lain-lain', amount: 5000 }); render(); },
  qdel(b) { const q = readQuickInputs(); q.splice(+b.dataset.i, 1); S().quick = q; save(); render(); },
  qsave() {
    const q = readQuickInputs();
    if (q.some(x => !(x.amount > 0))) { toast('Nominal tombol harus lebih dari 0', 'err'); return; }
    S().quick = q; save(); render(); toast('Tombol disimpan');
  },
  goSettings: () => go('settings', { sub: 'keuangan' }),
  sub: b => go('settings', { sub: b.dataset.v }),
  back: () => history.back(),
  pdf: () => exportPdf(periodOf(todayS())),
  pdfHist: () => exportPdf(state.histPeriod || periodOf(todayS())),
  csv: () => exportCsv(),
  backup: () => backup(false),
  backupFoto: () => backup(true),
  async wipe() {
    if (!confirm('Hapus SEMUA catatan dan foto di HP ini? Tidak bisa dikembalikan kecuali punya backup.')) return;
    if (!confirm('Yakin? Ketuk OK sekali lagi untuk menghapus.')) return;
    db = { settings: freshSettings(), txs: [] };
    save();
    try { await idb.clear(); } catch (e) { /* abaikan */ }
    go('home'); toast('Semua data dihapus', 'del');
  },
  calSel(b) { cal.sel = b.dataset.v; if (cal.sel.slice(0, 7) !== cal.month) cal.month = cal.sel.slice(0, 7); renderCalendar(); },
  calNav(b) {
    const [y, m] = cal.month.split('-').map(Number), d = new Date(y, m - 1 + Number(b.dataset.n), 1);
    cal.month = ds(d).slice(0, 7);
    cal.sel = cal.month === todayS().slice(0, 7) ? todayS() : `${cal.month}-01`;
    renderCalendar();
  },
  calAdd() { openForm(null, { date: cal.sel }); },
  notifOn: () => notifOn(),
  async notifOff() {
    const sub = await getPushSub();
    try { if (sub) await sub.unsubscribe(); } catch (e) { /* abaikan */ }
    NP().endpoint = ''; save();
    fillNotifBox(); toast('Notifikasi dimatikan di HP ini', 'del');
  },
  async notifTest() {
    const c = compute();
    const ok = await showLocalNotif('Halo dari Dompi!', `Notifikasi sudah jalan. Sisa jatah hari ini ${rp(c.leftToday)}.`, 'uji');
    toast(ok ? 'Notifikasi uji terkirim. Cek bilah notifikasi.' : 'Notifikasi uji gagal. Cek izin notifikasi.', ok ? 'ok' : 'err');
  },
  async notifCopy() {
    const ta = $('#notifCode');
    if (!ta) return;
    try { await navigator.clipboard.writeText(ta.value); }
    catch (e) { ta.select(); try { document.execCommand('copy'); } catch (e2) { /* abaikan */ } }
    toast('Kode disalin. Tempel dan kirim ke Claude.', 'ok');
  },
  async notifShare() {
    const ta = $('#notifCode');
    if (ta) try { await navigator.share({ title: 'Kode notifikasi Dompi', text: ta.value }); } catch (e) { /* dibatalkan */ }
  },
  async install() {
    if (!installEvt) return;
    installEvt.prompt();
    await installEvt.userChoice;
    installEvt = null;
    render();
  }
};

function onAct(e) {
  if (e.target.closest('[data-close]')) { closeSheet(); return; }
  const b = e.target.closest('[data-act]');
  if (b && ACT[b.dataset.act]) { e.preventDefault(); ACT[b.dataset.act](b, e); }
}
view.addEventListener('click', onAct);
sheet.addEventListener('click', onAct);
$('#periodLabel').addEventListener('click', openCalendar);
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  if (b.dataset.tab === 'add') { if (sheetOpen && sheetMode === 'form') closeSheet(); else openForm(); return; }
  if (sheetOpen) { closeSheet(true); go(b.dataset.tab, {}, 'replace'); return; }
  go(b.dataset.tab);
}));

// Ganti hari saat aplikasi dibiarkan terbuka.
let lastDay = todayS();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && todayS() !== lastDay) { lastDay = todayS(); if (!sheetOpen) render(); }
});

// Ketuk notifikasi malam: buka form catat.
function openFromNotif(act) {
  if (act !== 'catat') return;
  if (popOpen()) hideToast();
  if (!sheetOpen) openForm();
}
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => {
  if (e.data && e.data.type === 'notif') openFromNotif(e.data.act);
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

/* ================= QR setup (#setup=...) ================= */

// Isi pengaturan pribadi dari QR yang dibuat di laptop. Bagian setelah # tidak pernah dikirim ke server.
const CAT_OK = new Set(KELUAR);
const validPlan = a => Array.isArray(a) && a.every(x => x && CAT_OK.has(x.cat) && Number.isFinite(x.amount) && x.amount >= 0 && (x.type === 'tetap' || x.type === 'harian'));
async function decodeSetup(code) {
  const raw = code.slice(1).replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(raw + '='.repeat((4 - (raw.length % 4)) % 4)), c => c.charCodeAt(0));
  if (code[0] === 'z') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return JSON.parse(await new Response(stream).text());
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}
async function applySetupFromHash() {
  const m = location.hash.match(/^#setup=([A-Za-z0-9_-]+)$/);
  if (!m) return;
  try { history.replaceState(history.state, '', location.pathname + location.search); } catch (e) { /* abaikan */ }
  let d;
  try { d = await decodeSetup(m[1]); } catch (e) { toast('Kode setup rusak. Scan ulang QR-nya.', 'err'); return; }
  const out = {};
  if (Number.isInteger(d.paydayDay) && d.paydayDay >= 1 && d.paydayDay <= 28) out.paydayDay = d.paydayDay;
  for (const k of ['salary', 'anchorBalance', 'savingsTarget']) if (Number.isFinite(d[k]) && d[k] >= 0) out[k] = d[k];
  if (typeof d.anchorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.anchorDate)) out.anchorDate = d.anchorDate;
  if (validPlan(d.template)) out.template = d.template;
  if (d.overrides && typeof d.overrides === 'object' && Object.entries(d.overrides).every(([k, v]) => /^\d{4}-\d{2}-\d{2}$/.test(k) && validPlan(v))) out.overrides = d.overrides;
  if (Array.isArray(d.quick) && d.quick.length <= 8 && d.quick.every(q => q && typeof q.label === 'string' && CAT_OK.has(q.cat) && q.amount > 0)) {
    out.quick = d.quick.map(q => ({ label: q.label.slice(0, 24), cat: q.cat, amount: q.amount }));
  }
  if (!Object.keys(out).length) { toast('Kode setup tidak berisi pengaturan', 'err'); return; }
  if (S().configured && !confirm('Ganti pengaturan dengan isi QR ini? Catatan pengeluaranmu tetap aman.')) return;
  Object.assign(S(), out, { configured: true });
  if (save()) { go('home'); toast('Pengaturan awal terpasang', 'ok'); }
}
window.addEventListener('hashchange', applySetupFromHash);

// Titik awal riwayat: halaman root, lalu Beranda di atasnya.
try {
  history.replaceState({ root: true }, '');
  history.pushState({ tab: 'home', sub: null }, '');
} catch (e) { /* abaikan */ }
// Safari iPhone mengabaikan user-scalable=no, jadi cegah cubit-zoom di sini.
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('touchmove', e => { if (e.touches && e.touches.length > 1) e.preventDefault(); }, { passive: false });

setNavHeight();
renderChrome();
showSkeleton(state.tab, null);
applySetupFromHash();
restoreDraft();
{
  const q = new URLSearchParams(location.search);
  if (q.get('dari') === 'notif') {
    try { history.replaceState(history.state, '', location.pathname); } catch (e) { /* abaikan */ }
    if (q.get('act') === 'catat') setTimeout(() => openFromNotif('catat'), SKELETON_MS + 50);
  }
}
queueNotifSync();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) setTimeout(checkPushSub, 1500);
requestAnimationFrame(() => requestAnimationFrame(() => { const i = $('.tab-ind'); if (i) i.classList.add('ready'); }));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveIndicator);
