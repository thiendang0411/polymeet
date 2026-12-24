// Chỉ lo một việc: mở ứng dụng lúc mất mạng (hoặc máy chủ đang khởi động lại) thì hiện trang báo thay vì màn hình lỗi.
// Không lưu sẵn mã nguồn, nên bản cập nhật luôn có ngay khi tải lại.
const CACHE = 'pm-offline-2', PAGE = '/offline.html';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll([PAGE, '/icons/icon-192.png'])).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('pm-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  if (u.pathname === '/icons/icon-192.png') return e.respondWith(fetch(e.request).catch(() => caches.match(u.pathname)));
  if (e.request.mode !== 'navigate' || !(u.pathname === '/' || u.pathname === '/app' || u.pathname.startsWith('/r/'))) return;
  // Máy chủ miễn phí ngủ khi vắng người, lúc thức dậy có thể im lặng gần một phút: quá 8 giây thì hiện trang chờ,
  // trang đó tự mở lại ứng dụng ngay khi máy chủ trả lời. Yêu cầu gốc vẫn chạy tiếp để đánh thức máy chủ.
  const page = () => caches.match(PAGE);
  const real = fetch(e.request).then((r) => ([502, 503, 504].includes(r.status) ? page() : r)).catch(page);
  e.respondWith(Promise.race([real, new Promise((ok) => setTimeout(ok, 8000)).then(page).then((r) => r || real)]));
});
