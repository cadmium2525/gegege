/* オフライン対応：最初に全部のファイルを保存し、以後は保存したものを使う（更新時は VERSION を上げる） */
const VERSION = 'comet-v12';
const FILES = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'js/app.js', 'js/challenge.js', 'js/strip.js', 'js/reels.js', 'js/lcd.js', 'js/audio.js', 'js/store.js', 'js/symbols.js',
  'js/ranking.js', 'js/ranking-config.js', 'js/title.js',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png',
  'audio/sounds.json', 'audio/bgm_big.mp3',
  'audio/se_lever.mp3', 'audio/se_stop.mp3', 'audio/se_stop3.mp3', 'audio/se_bita_cut.mp3', 'audio/se_bita_ok.mp3', 'audio/se_bita_ng.mp3',
  'audio/se_fanfare_big.mp3', 'audio/se_clear.mp3', 'audio/se_best.mp3',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (new URL(e.request.url).origin !== self.location.origin) return; // ランキング（Firebase）などは、そのままネットへ
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((r) => r || fetch(e.request)));
});
