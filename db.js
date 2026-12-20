// Lưu trữ bền vững cho phần quản trị: tài khoản admin, cài đặt, khóa API, lịch sử cuộc họp.
// - Có SUPABASE_URL + SUPABASE_KEY: lưu trong Supabase (gói Render Free mất ổ đĩa khi khởi động lại).
//   Bảng nằm trong schema riêng "polymeet", chỉ truy cập được qua các hàm pm_* có kiểm tra mã bí mật của máy chủ.
// - Không có: lưu file trong DATA_DIR (chạy trên máy).
const fs = require('fs');
const path = require('path');

const URL_ = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const KEY = process.env.SUPABASE_KEY || '';
let secret = '', mode = 'file', DIR = '', HIST = '';
const kv = new Map();

async function rpc(fn, args) {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, 'content-type': 'application/json', ...(KEY.startsWith('eyJ') ? { authorization: `Bearer ${KEY}` } : {}) },
    body: JSON.stringify(args),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Supabase ${fn} ${r.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const kvFile = () => path.join(DIR, 'admin-kv.json');
const archFile = (id) => path.join(HIST, `${String(id).replace(/[^\w-]/g, '')}.json`);

/** Gọi 1 lần khi khởi động. Trả về 'supabase' hoặc 'file'. */
async function init({ dataDir, historyDir, serverSecret }) {
  DIR = dataDir; HIST = historyDir; secret = serverSecret;
  if (URL_ && KEY) {
    try {
      const ok = await rpc('pm_claim', { p_secret: secret });
      if (!ok) throw new Error('mã bí mật không khớp (dữ liệu Supabase đã thuộc về máy chủ khác)');
      for (const row of await rpc('pm_kv_all', { p_secret: secret }) || []) kv.set(row.k, row.v);
      mode = 'supabase';
      return mode;
    } catch (e) { console.log(`Không dùng được Supabase, lưu tạm trên đĩa: ${String(e.message).slice(0, 200)}`); }
  }
  try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(kvFile(), 'utf8')))) kv.set(k, v); } catch { /* chưa có */ }
  mode = 'file';
  return mode;
}

const get = (k, def) => (kv.has(k) ? kv.get(k) : def);
let fileTimer = null;
async function set(k, v) {
  if (v === undefined || v === null) kv.delete(k); else kv.set(k, v);
  if (mode === 'supabase') return rpc('pm_kv_set', { p_secret: secret, p_k: k, p_v: v ?? null });
  clearTimeout(fileTimer);
  fileTimer = setTimeout(() => fs.writeFile(kvFile(), JSON.stringify(Object.fromEntries(kv)), { mode: 0o600 }, () => {}), 200);
}

// ---------- Lịch sử cuộc họp ----------
function searchText(a) {
  const parts = [a.title, a.roomId, ...Object.values(a.participants || {}).map((p) => p.name)];
  for (const m of a.messages || []) parts.push(m.name, m.text, m.file?.name, ...Object.values(m.translations || {}));
  for (const s of a.speech || []) parts.push(s.name, s.text);
  return parts.filter(Boolean).join('\n').toLowerCase();
}
const metaOf = (a) => ({
  id: a.id, roomId: a.roomId, title: a.title, startedAt: a.startedAt, endedAt: a.endedAt, tz: a.tz,
  participants: Object.values(a.participants || {}).map((p) => ({ name: p.name, lang: p.lang, role: p.role })),
  messages: (a.messages || []).filter((m) => m.type !== 'system').length, speech: (a.speech || []).length,
  summary: Object.values(a.minutes || {}).find((x) => x.ai)?.data?.summary || '',
  tasks: Object.values(a.minutes || {}).find((x) => x.ai)?.data?.tasks?.length || 0,
});

async function archPut(a) {
  if (mode === 'supabase') return rpc('pm_arch_put', { p_secret: secret, p_id: a.id, p_meta: metaOf(a), p_data: a, p_search: searchText(a) });
  fs.writeFileSync(archFile(a.id), JSON.stringify(a));
}
async function archGet(id) {
  if (mode === 'supabase') return rpc('pm_arch_get', { p_secret: secret, p_id: String(id) });
  try { return JSON.parse(fs.readFileSync(archFile(id), 'utf8')); } catch { return null; }
}
/** Danh sách (mới nhất trước). Có q: kèm toàn bộ dữ liệu để tìm đoạn khớp. */
async function archList({ q = '', from = null, to = null, limit = 500 } = {}) {
  if (mode === 'supabase') {
    const rows = await rpc('pm_arch_list', { p_secret: secret, p_q: q, p_from: from ? new Date(from).toISOString() : null, p_to: to ? new Date(to).toISOString() : null, p_limit: limit });
    return (rows || []).map((r) => ({ meta: r.meta, data: r.data }));
  }
  const out = [];
  for (const f of fs.readdirSync(HIST)) {
    if (!f.endsWith('.json')) continue;
    let a; try { a = JSON.parse(fs.readFileSync(path.join(HIST, f), 'utf8')); } catch { continue; }
    if ((from && a.startedAt < from) || (to && a.startedAt >= to)) continue;
    if (q && !searchText(a).includes(q.toLowerCase())) continue;
    out.push({ meta: metaOf(a), data: q ? a : null });
  }
  return out.sort((x, y) => y.meta.startedAt - x.meta.startedAt).slice(0, limit);
}
async function archDel(ids) {
  ids = ids.map(String);
  if (mode === 'supabase') return rpc('pm_arch_del', { p_secret: secret, p_ids: ids });
  let n = 0;
  for (const id of ids) { try { fs.unlinkSync(archFile(id)); n++; } catch { /* */ } }
  return n;
}

/** Đọc lại các khóa có tiền tố cho trước (bản chạy trước vừa ghi xong khi máy chủ đổi phiên bản). */
let refreshing = null, refreshedAt = 0;
function refresh(prefixes) {
  if (mode !== 'supabase' || Date.now() - refreshedAt < 3000) return refreshing || Promise.resolve();
  refreshedAt = Date.now();
  refreshing = rpc('pm_kv_all', { p_secret: secret })
    .then((rows) => { for (const row of rows || []) if (prefixes.some((p) => row.k.startsWith(p))) kv.set(row.k, row.v); })
    .catch((e) => console.log('Đọc lại dữ liệu phòng lỗi:', String(e.message).slice(0, 120)));
  return refreshing;
}
const keys = (prefix) => [...kv.keys()].filter((k) => k.startsWith(prefix));
module.exports = { refresh, keys, init, get, set, archPut, archGet, archList, archDel, metaOf, mode: () => mode };
