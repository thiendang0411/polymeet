// Chỉ lo một việc: mở ứng dụng lúc mất mạng (hoặc máy chủ đang khởi động lại) thì hiện trang báo thay vì màn hình lỗi.
// Không lưu sẵn mã nguồn, nên bản cập nhật luôn có ngay khi tải lại.
const CACHE = 'pm-offline-1', PAGE = '/offline.html';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll([PAGE, '/icons/icon-192.png'])).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('pm-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (u.pathname === '/icons/icon-192.png') return e.respondWith(fetch(e.request).catch(() => caches.match(u.pathname)));
  if (e.request.mode !== 'navigate' || !(u.pathname === '/' || u.pathname === '/app' || u.pathname.startsWith('/r/'))) return;
  e.respondWith(fetch(e.request).then((r) => ([502, 503, 504].includes(r.status) ? caches.match(PAGE) : r)).catch(() => caches.match(PAGE)));
});
