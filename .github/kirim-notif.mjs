// Mengirim push "pagi" atau "malam" ke HP yang terdaftar di secret PUSH_SUB.
// Isi pesan (angka jatah) disusun oleh service worker di HP, bukan di sini.
import webpush from 'web-push';

const kind = process.env.KIND === 'malam' ? 'malam' : 'pagi';
const { VAPID_PUBLIC, VAPID_PRIVATE, PUSH_SUB } = process.env;
if (!VAPID_PUBLIC || !VAPID_PRIVATE || !PUSH_SUB) {
  console.log('Secret VAPID_PRIVATE atau PUSH_SUB belum diisi, lewati.');
  process.exit(0);
}
webpush.setVapidDetails('https://hudasamsul.github.io/jatah/', VAPID_PUBLIC, VAPID_PRIVATE);

let subs = JSON.parse(PUSH_SUB);
if (!Array.isArray(subs)) subs = [subs];
let gagal = 0;
for (const [i, sub] of subs.entries()) {
  try {
    const r = await webpush.sendNotification(sub, JSON.stringify({ kind }), { TTL: 4 * 3600, urgency: 'high', topic: kind });
    console.log(`HP ${i + 1}: terkirim (${r.statusCode})`);
  } catch (e) {
    gagal++;
    console.log(`HP ${i + 1}: gagal (${e.statusCode || e.message})${e.statusCode === 404 || e.statusCode === 410 ? ' - kode kedaluwarsa, minta kode baru dari aplikasi' : ''}`);
  }
}
if (gagal === subs.length) process.exit(1);
