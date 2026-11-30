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
  try { localStorage.setItem(KEY, JSON.stringify(db)); return true; }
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
  render();
  let dir = null;
  if (from !== to) dir = to > from ? 'slide-r' : 'slide-l';
  else if (sub !== prevSub) dir = sub ? 'slide-r' : 'slide-l';
  if (dir && !reduceMotion()) {
    view.classList.remove('slide-l', 'slide-r');
    void view.offsetWidth; // ulang animasi
    view.classList.add(dir);
  }
  window.scrollTo(0, 0);
}
function render() {
  document.querySelectorAll('.tabs button[data-tab]').forEach(b => {
    const on = b.dataset.tab === state.tab;
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  moveIndicator();
  const p = periodOf(todayS());
  $('#periodLabel').textContent = `${dShort(maxS(p.start, S().anchorDate))} – ${dShort(p.end)}`;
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

/* ---------- Notifikasi ---------- */

const TOAST_ICON = {
  ok: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  err: '<path d="M7 7l10 10M17 7L7 17"/>',
  del: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  info: '<path d="M12 7.5v.5M12 11v6"/>'
};
let toastTimer, toastHideTimer;
// type: 'ok' (berhasil), 'err' (gagal), 'del' (hapus), 'info'. action: { label, fn } untuk tombol Batal.
function toast(msg, type = 'ok', action) {
  const el = $('#toast');
  const dur = action ? 5000 : type === 'err' ? 3500 : 2600;
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  el.className = 'toast t-' + type;
  el.setAttribute('role', type === 'err' ? 'alert' : 'status');
  el.innerHTML = `<span class="t-ic"><svg viewBox="0 0 24 24" aria-hidden="true">${TOAST_ICON[type] || TOAST_ICON.info}</svg></span>
    <span class="t-msg">${esc(msg)}</span>
    ${action ? `<button type="button">${esc(action.label)}</button>` : ''}
    <i class="t-timer" style="animation-duration:${dur}ms"></i>`;
  el.hidden = false;
  void el.offsetWidth; // ulang animasi kalau notifikasi sebelumnya masih tampil
  el.classList.add('show');
  if (action) el.querySelector('button').onclick = () => { hideToast(); action.fn(); };
  toastTimer = setTimeout(hideToast, dur);
}
function hideToast() {
  const el = $('#toast');
  clearTimeout(toastTimer);
  if (el.hidden) return;
  el.classList.remove('show');
  el.classList.add('hide');
  toastHideTimer = setTimeout(() => { el.hidden = true; el.classList.remove('hide'); }, reduceMotion() ? 0 : 300);
}

/* ---------- Modal dari bawah ---------- */

function openForm(id, preset) {
  initForm(id, preset);
  renderAdd();
  if (sheetOpen) return;
  sheetOpen = true;
  sheet.hidden = false;
  setNavHeight();
  setAddButton(true);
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
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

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
        <label class="btn pink" for="camIn">Foto struk</label>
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
  for (const id of ['camIn', 'picIn']) $('#' + id).addEventListener('change', e => { handlePhoto(e.target.files[0]); e.target.value = ''; });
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
  if (o.st === 'loading') return `<div class="note">Membaca struk... ${Math.round(o.p * 100)}%${o.p === 0 ? ' (pertama kali perlu unduh pembaca struk, tunggu sebentar)' : ''}</div>${bar(o.p, 1)}`;
  if (o.st === 'err') return `<div class="note err">${esc(o.msg)}</div>`;
  const r = o.r;
  const got = [r.total ? 'total ' + rp(r.total) : '', r.date ? 'tanggal ' + dShort(r.date) : '', r.store ? 'toko ' + r.store : ''].filter(Boolean);
  return got.length
    ? `<div class="note good">Terbaca: ${esc(got.join(', '))}. Cek lagi angkanya sebelum simpan.</div>`
    : `<div class="note err">Tulisan struk kurang jelas. Isi nominal manual, fotonya tetap tersimpan.</div>`;
}
function updOcr() { const b = $('#ocrBox'); if (b) b.innerHTML = ocrHtml(); }

async function handlePhoto(file) {
  if (!file || !F) return;
  const form = F;
  try { form.newPhoto = await compressPhoto(file); form.removePhoto = false; }
  catch (e) { toast('Gambar tidak bisa dibuka', 'err'); return; }
  if (F !== form) return;
  showPhoto();
  form.ocr = { st: 'loading', p: 0 };
  updOcr();
  try {
    const r = await readReceipt(file, p => { form.ocr.p = p; if (F === form) updOcr(); });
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
  if (F === form && sheetOpen) renderAdd();
}

async function saveForm() {
  if (!(F.amount > 0)) { toast('Isi nominal dulu', 'err'); $('#fAmount').focus(); return; }
  if (!F.date) { toast('Isi tanggal dulu', 'err'); return; }
  const isNew = !F.id;
  const id = F.id || uid();
  const tx = { id, type: F.type, cat: F.cat, amount: F.amount, note: F.note.trim(), date: F.date, created: F.created || Date.now(), photo: false };
  try {
    if (F.newPhoto) { await idb.put(id, F.newPhoto); tx.photo = true; }
    else if (F.photo && !F.removePhoto) tx.photo = true;
    else if (F.photo && F.removePhoto) await idb.del(id);
  } catch (e) { toast('Foto gagal disimpan, catatan tetap tersimpan', 'err'); }
  const i = db.txs.findIndex(x => x.id === id);
  if (i >= 0) db.txs[i] = tx; else db.txs.push(tx);
  if (!save()) return;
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
    toast('Catatan dikembalikan', 'ok');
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

async function readReceipt(file, onProgress) {
  await loadTesseract();
  const cv = await toCanvas(file, 1800);
  // Abu-abu + kontras supaya struk kertas thermal yang pudar lebih terbaca.
  const ctx = cv.getContext('2d');
  const img = ctx.getImageData(0, 0, cv.width, cv.height);
  const px = img.data;
  for (let i = 0; i < px.length; i += 4) {
    const g = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const v = Math.max(0, Math.min(255, (g - 128) * 1.5 + 140));
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  const worker = await Tesseract.createWorker('ind', 1, {
    logger: m => { if (m.status === 'recognizing text') onProgress(m.progress || 0); }
  });
  try {
    const { data } = await worker.recognize(cv);
    return parseReceipt(data.text || '');
  } finally {
    await worker.terminate();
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
  return { total, date, store, cat: cat || 'Lain-lain', text };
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
  const groups = {};
  for (const t of txs) (groups[t.date] = groups[t.date] || []).push(t);
  view.innerHTML = `
    ${periodNav('histOff', p)}
    <div class="grid2">${stat('Masuk', rp(masuk))}${stat('Keluar', rp(keluar))}</div>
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
  { id: 'tombol', title: 'Tombol catat cepat', desc: 'Ubah tombol sekali ketuk di Beranda', color: 'var(--orange)',
    icon: '<path d="M13 3L4 14h7l-1 7 9-11h-7z"/>' },
  { id: 'data', title: 'Data & backup', desc: 'Ekspor Excel, backup, pulihkan, hapus data', color: 'var(--blue)',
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
        <button class="btn" data-act="csv">Ekspor ke Excel (CSV)</button>
        <button class="btn" data-act="backup">Backup tanpa foto</button>
        <button class="btn" data-act="backupFoto">Backup + foto struk</button>
        <label class="btn" for="restoreIn">Pulihkan dari backup</label>
        <input id="restoreIn" type="file" accept="application/json,.json" hidden>
        <button class="btn danger" data-act="wipe">Hapus semua data</button>
      </div>
    </section>`;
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

function exportCsv() {
  const q = v => `"${String(v).replace(/"/g, '""')}"`;
  const rows = [['Tanggal', 'Jenis', 'Kategori', 'Keterangan', 'Nominal']]
    .concat([...db.txs].sort((a, b) => a.date.localeCompare(b.date)).map(t => [t.date, t.type === 'masuk' ? 'Masuk' : 'Keluar', t.cat, t.note || '', t.amount]));
  download(`jatah-${todayS()}.csv`, '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n'), 'text/csv;charset=utf-8');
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
  download(`jatah-backup-${todayS()}.json`, JSON.stringify(out), 'application/json');
}
async function restore(file) {
  if (!file) return;
  let d;
  try { d = JSON.parse(await file.text()); } catch (e) { toast('File backup tidak bisa dibaca', 'err'); return; }
  if (!d || d.app !== 'jatah' || !Array.isArray(d.txs) || !d.settings) { toast('Ini bukan file backup Jatah', 'err'); return; }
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

/* ================= Aksi ================= */

const ACT = {
  quick(b) {
    const q = S().quick[+b.dataset.i];
    const t = { id: uid(), type: 'keluar', cat: q.cat, amount: q.amount, note: q.label, date: todayS(), created: Date.now(), photo: false };
    db.txs.push(t);
    if (!save()) { db.txs.pop(); return; }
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
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => {
  if (b.dataset.tab === 'add') { if (sheetOpen) closeSheet(); else openForm(); return; }
  if (sheetOpen) { closeSheet(true); go(b.dataset.tab, {}, 'replace'); return; }
  go(b.dataset.tab);
}));

// Ganti hari saat aplikasi dibiarkan terbuka.
let lastDay = todayS();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && todayS() !== lastDay) { lastDay = todayS(); if (!sheetOpen) render(); }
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
render();
applySetupFromHash();
requestAnimationFrame(() => requestAnimationFrame(() => { const i = $('.tab-ind'); if (i) i.classList.add('ready'); }));
if (document.fonts && document.fonts.ready) document.fonts.ready.then(moveIndicator);
