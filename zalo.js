// Gửi tin Zalo (ZNS - Zalo Notification Service) qua Zalo Official Account của doanh nghiệp.
// Cần: ZALO_ACCESS_TOKEN (token của OA) + mã mẫu tin đã được Zalo duyệt cho từng loại tin.
// Token OA hết hạn sau khoảng 25 giờ: nếu có ZALO_APP_ID + ZALO_APP_SECRET + ZALO_REFRESH_TOKEN thì tự xin token mới.
// Tham số mẫu tin dùng các tên: name, title, time, link, task, deadline (đặt đúng tên này khi tạo mẫu trên Zalo).

const SEND_URL = 'https://business.openapi.zalo.me/message/template';
const REFRESH_URL = 'https://oauth.zaloapp.com/v4/oa/access_token';

let onTokens = null; // gọi lại để lưu token mới (refresh token đổi mỗi lần làm mới)
const setTokenSaver = (fn) => { onTokens = fn; };

const env = (k) => (process.env[k] || '').trim();
const templateFor = (kind) => env({ invite: 'ZALO_TEMPLATE_INVITE', remind: 'ZALO_TEMPLATE_REMIND', task: 'ZALO_TEMPLATE_TASK' }[kind]) || env('ZALO_TEMPLATE_REMIND');
const available = (kind) => !!(env('ZALO_ACCESS_TOKEN') && templateFor(kind || 'invite'));

/** Chuẩn hoá số điện thoại Việt Nam về dạng 84xxxxxxxxx; trả '' nếu không hợp lệ */
function normPhone(s) {
  let d = String(s || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  if (d.startsWith('0')) d = '84' + d.slice(1);
  return /^84\d{9,10}$/.test(d) ? d : '';
}

async function refresh() {
  const appId = env('ZALO_APP_ID'), secret = env('ZALO_APP_SECRET'), rt = env('ZALO_REFRESH_TOKEN');
  if (!appId || !secret || !rt) return false;
  const r = await fetch(REFRESH_URL, {
    method: 'POST',
    headers: { secret_key: secret, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ app_id: appId, refresh_token: rt, grant_type: 'refresh_token' }),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) { console.log(`Làm mới token Zalo lỗi: ${JSON.stringify(j).slice(0, 200)}`); return false; }
  process.env.ZALO_ACCESS_TOKEN = j.access_token;
  if (j.refresh_token) process.env.ZALO_REFRESH_TOKEN = j.refresh_token;
  try { await onTokens?.({ ZALO_ACCESS_TOKEN: j.access_token, ZALO_REFRESH_TOKEN: j.refresh_token || rt }); } catch { /* bỏ qua */ }
  return true;
}

/**
 * Gửi một tin theo mẫu.
 * @param {string} kind invite | remind | task
 * @param {string} phone số điện thoại người nhận
 * @param {object} data tham số mẫu tin (name, title, time, link, task, deadline)
 */
async function send(kind, phone, data) {
  const p = normPhone(phone);
  if (!p) throw new Error('Số điện thoại không hợp lệ');
  const template = templateFor(kind);
  if (!env('ZALO_ACCESS_TOKEN') || !template) throw new Error('Chưa cấu hình Zalo');
  const clean = Object.fromEntries(Object.entries(data || {}).map(([k, v]) => [k, String(v ?? '').slice(0, 100)]));
  const call = () => fetch(SEND_URL, {
    method: 'POST',
    headers: { access_token: env('ZALO_ACCESS_TOKEN'), 'content-type': 'application/json' },
    body: JSON.stringify({ phone: p, template_id: template, template_data: clean, tracking_id: `pm${Date.now()}` }),
  }).then((r) => r.json().catch(() => ({ error: -1, message: `HTTP ${r.status}` })));
  let j = await call();
  // -124: token hết hạn / không hợp lệ -> làm mới rồi thử lại một lần
  if ((j.error === -124 || j.error === -216) && await refresh()) j = await call();
  if (j.error) throw new Error(`Zalo ${j.error}: ${j.message || 'lỗi'}`);
  return j.data || {};
}

module.exports = { send, available, normPhone, setTokenSaver };
