const path = require('path');
const fs = require('fs');
const PLATFORM_ENV = { ...process.env }; // biến do nền tảng (Render) đặt, trước khi nạp file/DB
// Đọc khóa API từ file .env (nếu có) trước khi nạp bộ dịch và giọng đọc
// Trên máy chủ: DATA_DIR trỏ tới ổ đĩa lưu trữ lâu dài (phòng, file tải lên, khóa nhập qua /admin)
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
fs.mkdirSync(DATA_DIR, { recursive: true });
const ENV_FILE = process.env.DATA_DIR ? path.join(DATA_DIR, 'keys.env') : path.join(__dirname, '.env');
// biến môi trường do nền tảng đặt sẵn được ưu tiên hơn file
if (fs.existsSync(ENV_FILE)) {
  for (const line of fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]] && m[2]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
const crypto = require('crypto');
const http = require('http');
const express = require('express');
const multer = require('multer');
const { Server } = require('socket.io');
const { translate, translateDict, translateList, detectLang, providers, reloadKeys, LANG_NAMES } = require('./translator');
const tts = require('./tts');
const stt = require('./stt');
const minutes = require('./minutes');
const db = require('./db');
const makeCards = require('./cards');
const zalo = require('./zalo');
const geo = require('./geo');
const { applyFixes } = require('./pdfrev');

const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = process.env.DATA_DIR ? path.join(DATA_DIR, 'uploads') : path.join(__dirname, 'uploads');
const ROOMS_DIR = path.join(DATA_DIR, 'rooms');
const I18N_DIR = path.join(DATA_DIR, 'i18n');
const HISTORY_DIR = path.join(DATA_DIR, 'history');
// bản dịch giao diện bằng Claude được lưu riêng, để khi thêm khóa Claude thì giao diện được dịch lại chuẩn hơn
const I18N_TAG = () => (providers.available.includes('claude') ? 'ai' : 'mt');
const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 50);
for (const d of [UPLOAD_DIR, ROOMS_DIR, I18N_DIR, HISTORY_DIR]) fs.mkdirSync(d, { recursive: true });

const app = express();
app.use(express.json({ limit: '64kb' }));
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6, pingInterval: 25e3, pingTimeout: 60e3 }); // tab chạy nền trả lời chậm: chờ lâu hơn trước khi coi là mất kết nối

const ROOM_RE = /^[a-z0-9-]{4,40}$/;
const rid = (n = 6) => crypto.randomBytes(n).toString('hex');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const clip = (s, n) => String(s ?? '').slice(0, n);
const validLang = (l) => (LANG_NAMES[l] ? l : 'en');
const COLORS = ['#b4541a', '#2f6f62', '#2c5f8a', '#6b4a86', '#8c3f5c', '#3f6b3a', '#7a5c1e', '#8a3a34', '#44507f', '#1f6a78'];

// =================== Phòng (lưu xuống đĩa) ===================
const rooms = new Map();
const runtime = new Map(); // id -> { users, waiting, hostMuted }
// floor: uid người đang được trao lời; floorLocked: các mic bị khoá vì lượt phát biểu đó; speakers: uid được nói xuyên suốt
const rt = (id) => { if (!runtime.has(id)) runtime.set(id, { users: new Map(), waiting: new Map(), hostMuted: new Set(), observers: new Set(), floor: null, floorLocked: new Set(), speakers: new Set() }); return runtime.get(id); };

for (const f of fs.readdirSync(ROOMS_DIR)) {
  try { const r = JSON.parse(fs.readFileSync(path.join(ROOMS_DIR, f), 'utf8')); rooms.set(r.id, r); } catch { /* bỏ qua */ }
}
const saveTimers = new Map();
// Gói Render miễn phí mất ổ đĩa khi máy chủ khởi động lại: giữ riêng phần cài đặt của phòng
// (phòng chờ, khóa phòng, quyền, tên, người đã được duyệt) trong kho bền vững để không bị trả về mặc định.
const essSaved = new Map();
function roomEssentials(r) {
  const adm = Object.entries(r.admitted || {}).slice(-300);
  return { settings: r.settings, title: r.title || '', info: r.info || null, admitted: Object.fromEntries(adm), banned: (r.banned || []).slice(-300) };
}
function saveEssentials(r) {
  const ess = roomEssentials(r), js = JSON.stringify(ess);
  if (essSaved.get(r.id) === js) return;
  essSaved.set(r.id, js);
  db.set(`room:${r.id}`, ess).catch((e) => console.log('Lưu cài đặt phòng lỗi:', String(e.message).slice(0, 120)));
}
function restoreEssentials(r) {
  const ess = db.get(`room:${r.id}`);
  if (!ess) return;
  if (ess.settings) r.settings = { ...r.settings, ...ess.settings };
  if (ess.title) r.title = ess.title;
  if (ess.info) r.info = ess.info;
  r.admitted = { ...(ess.admitted || {}), ...(r.admitted || {}) };
  r.banned = [...new Set([...(ess.banned || []), ...(r.banned || [])])];
  essSaved.set(r.id, JSON.stringify(roomEssentials(r)));
}
// Nội dung chat + phiên họp đang diễn ra cũng được giữ trong kho bền vững (gộp 10 giây một lần),
// để máy chủ khởi động lại thì mọi người vào lại vẫn thấy đủ tin nhắn.
const CHAT_KEEP = 7 * 864e5;
const keepChat = () => db.mode() === 'supabase' || process.env.PERSIST_CHAT === '1';
const chatTimers = new Map();
function chatSnapshot(r) {
  let n = 600, snap, size;
  do {
    const messages = r.messages.slice(-n), ids = new Set(messages.map((m) => m.id));
    snap = {
      ts: Date.now(), messages, pins: r.pins || [], tasks: r.tasks || [], devices: r.devices || {},
      annotations: Object.fromEntries(Object.entries(r.annotations || {}).filter(([k]) => ids.has(k))),
      quiz: Object.fromEntries(Object.entries(r.quiz || {}).filter(([k]) => ids.has(k))),
      meeting: r.meeting ? { ...r.meeting, speech: r.meeting.speech.slice(-2000) } : null,
    };
    size = JSON.stringify(snap).length; n = Math.floor(n / 2);
  } while (size > 3e6 && n > 20);
  return snap;
}
async function flushChat(r) {
  clearTimeout(chatTimers.get(r.id)); chatTimers.delete(r.id);
  if (rooms.get(r.id) !== r) return;
  await db.set(`chat:${r.id}`, chatSnapshot(r)).catch((e) => console.log('Lưu chat phòng lỗi:', String(e.message).slice(0, 120)));
}
function saveChat(r) {
  if (!keepChat() || chatTimers.has(r.id) || (!r.messages.length && !r.meeting)) return;
  chatTimers.set(r.id, setTimeout(() => flushChat(r), 10e3));
}
function restoreChat(r) {
  const c = keepChat() && db.get(`chat:${r.id}`);
  if (!c || !Array.isArray(c.messages) || Date.now() - c.ts > CHAT_KEEP) return;
  Object.assign(r, structuredClone({ messages: c.messages, pins: c.pins || [], tasks: c.tasks || [], devices: c.devices || {}, annotations: c.annotations || {}, quiz: c.quiz || {}, meeting: c.meeting || null }));
  if (r.meeting) setImmediate(() => { if (!rt(r.id).users.size) scheduleEnd(r, MEETING_GRACE); armMeetingClock(r); });
}
/** Phòng chưa có trong bộ nhớ (vừa khởi động lại): đọc bản mới nhất từ kho bền vững trước khi dựng lại */
async function loadRoom(id) {
  id = String(id || '');
  if (!rooms.has(id) && signedId(id)) await db.refresh(['room:', 'chat:']);
  return getRoom(id);
}
function saveRoom(r) {
  clearTimeout(saveTimers.get(r.id));
  if (rooms.get(r.id) === r) { saveEssentials(r); saveChat(r); }
  saveTimers.set(r.id, setTimeout(() => { if (rooms.get(r.id) === r) fs.writeFile(path.join(ROOMS_DIR, `${r.id}.json`), JSON.stringify(r), () => {}); }, 800)); // phòng đã xoá thì không ghi lại
}
// Mã phòng tự ký (HMAC) để link mời vẫn dùng được kể cả khi máy chủ khởi động lại và mất dữ liệu
// (gói miễn phí): phòng được tạo lại từ chính mã phòng, chủ phòng vẫn giữ quyền nhờ khóa suy ra từ ROOM_SECRET.
const SECRET_FILE = path.join(DATA_DIR, 'room-secret');
const ROOM_SECRET = process.env.ROOM_SECRET || (() => {
  try { return fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch { const k = rid(32); fs.writeFileSync(SECRET_FILE, k, { mode: 0o600 }); return k; }
})();
const hmac = (s) => crypto.createHmac('sha256', ROOM_SECRET).update(s).digest('hex');
if (!process.env.GMAIL_SCRIPT_SECRET) process.env.GMAIL_SCRIPT_SECRET = hmac('gmail-relay').slice(0, 32);
const SIGNED_RE = /^([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})$/;
const signedId = (id) => { const m = SIGNED_RE.exec(id); return !!m && hmac(`room:${m[1]}${m[2]}`).slice(0, 4) === m[3]; };
const hostKeyFor = (id) => hmac(`host:${id}`).slice(0, 32);
const DEFAULT_SETTINGS = { lobby: true, locked: false, allowUnmute: true, allowShare: true, allowChat: true, allowPrivate: true, allowAnnotate: true, context: '' };
function newRoom(id) {
  return {
    id, hostKeyHash: sha(hostKeyFor(id)), title: '', createdAt: Date.now(),
    settings: { ...DEFAULT_SETTINGS },
    admitted: {}, banned: [], messages: [], pins: [], annotations: {}, quiz: {}, devices: {},
  };
}
function createRoom() {
  const a = rid(2), b = rid(2);
  const id = `${a}-${b}-${hmac(`room:${a}${b}`).slice(0, 4)}`;
  const r = newRoom(id);
  rooms.set(id, r); saveRoom(r);
  return { id, hostKey: hostKeyFor(id) };
}
/** Lấy phòng; nếu đã mất (máy chủ khởi động lại) mà mã phòng hợp lệ thì tạo lại */
function getRoom(id) {
  id = String(id || '');
  let r = rooms.get(id);
  if (!r && signedId(id)) { r = newRoom(id); restoreEssentials(r); restoreChat(r); rooms.set(id, r); saveRoom(r); }
  if (r) { r.settings = { ...DEFAULT_SETTINGS, ...r.settings }; r.annotations ||= {}; r.devices ||= {}; r.tasks ||= []; }
  return r;
}
// =================== HTTP ===================
const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 10);
    cb(null, `${Date.now()}-${rid(8)}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: MAX_FILE_MB * 1024 * 1024 } });
const tokens = new Map(); // phiên đăng nhập phòng -> { sid, roomId, uid } (bảo vệ upload, TTS, tải biên bản)
const authed = (req) => tokens.has(String(req.query.t || req.headers['x-session'] || ''));

app.post('/api/upload', (req, res) => {
  if (!authed(req)) return res.status(401).json({ error: 'unauthorized' });
  upload.single('file')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? `> ${MAX_FILE_MB}MB` : err.message });
    if (!req.file) return res.status(400).json({ error: 'no file' });
    const name = Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    res.json({ url: `/uploads/${req.file.filename}`, name: clip(name, 200), size: req.file.size, mime: req.file.mimetype });
  });
});
const INLINE_RE = /\.(png|jpe?g|gif|webp|bmp|mp3|wav|ogg|webm|m4a|mp4|mov|pdf)$/i;
app.use('/uploads', express.static(UPLOAD_DIR, {
  maxAge: '30d', immutable: true, // tên file là duy nhất -> trình duyệt giữ trong bộ nhớ đệm, mở lại ảnh tức thì
  setHeaders: (res, fp) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (!INLINE_RE.test(fp)) res.setHeader('Content-Disposition', 'attachment');
  },
}));

// pdf.js (Mozilla) để mở PDF trên bảng trắng ngay trong trình duyệt
app.use('/vendor/pdfjs', express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'build'), { maxAge: '7d' }));
// bản tương thích: iPad/iPhone và trình duyệt cũ chưa có các hàm JavaScript mới mà bản thường cần
app.use('/vendor/pdfjs-legacy', express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'legacy', 'build'), { maxAge: '7d' }));
app.use('/vendor/pdfjs/cmaps', express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'cmaps'), { maxAge: '7d' }));
app.use('/vendor/pdfjs/fonts', express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'standard_fonts'), { maxAge: '7d' }));
app.use('/vendor/pdfjs/wasm', express.static(path.join(__dirname, 'node_modules', 'pdfjs-dist', 'wasm'), { maxAge: '7d' }));

// ---------- Chủ phòng gửi email lịch họp cho thành viên ----------
const inviteBudgetHttp = new Map(); // roomId -> { n, day }
function icsEscape(s) { return String(s || '').replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n'); }
function buildIcs({ uid, title, desc, url, start, durMin, tz }) {
  const dt = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = start + (durMin > 0 ? durMin : 60) * 60e3;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PolyMeet//VN', 'CALSCALE:GREGORIAN', 'METHOD:REQUEST',
    'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${dt(Date.now())}`, `DTSTART:${dt(start)}`, `DTEND:${dt(end)}`,
    `SUMMARY:${icsEscape(title)}`, `DESCRIPTION:${icsEscape(desc + '\n\n' + url)}`, `URL:${icsEscape(url)}`, `LOCATION:${icsEscape(url)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT10M', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(title)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
app.post('/api/room/:id/invite-email', async (req, res) => {
  const r = rooms.get(String(req.params.id)) || (signedId(String(req.params.id)) ? getRoom(String(req.params.id)) : null);
  if (!r) return res.status(404).json({ error: 'Không tìm thấy phòng' });
  const { hostKey, emails, phones, when, durationMin, note, lang, remindMin } = req.body || {};
  if (!hostKey || sha(hostKey) !== r.hostKeyHash) return res.status(403).json({ error: 'Chỉ chủ phòng mới gửi được lịch họp' });
  const list = [...new Set((Array.isArray(emails) ? emails : []).map((e) => String(e).trim().toLowerCase()).filter((e) => minutes.EMAIL_RE.test(e)))].slice(0, 50);
  const tels = [...new Set((Array.isArray(phones) ? phones : []).map(zalo.normPhone).filter(Boolean))].slice(0, 50);
  if (!list.length && !tels.length) return res.status(400).json({ error: 'Chưa có địa chỉ email hoặc số điện thoại hợp lệ nào' });
  if (list.length && !minutes.mailProvider()) return res.status(503).json({ error: 'Máy chủ chưa cấu hình gửi email (xem trang Khóa API)' });
  if (tels.length && !zalo.available('invite')) return res.status(503).json({ error: 'Máy chủ chưa cấu hình Zalo (xem trang Khóa API)' });
  const day = new Date().toISOString().slice(0, 10);
  const b = inviteBudgetHttp.get(r.id) || { n: 0, day };
  if (b.day !== day) { b.n = 0; b.day = day; }
  if (b.n + list.length + tels.length > 200) return res.status(429).json({ error: 'Phòng này đã gửi quá nhiều lời mời hôm nay, thử lại ngày mai' });
  b.n += list.length + tels.length; inviteBudgetHttp.set(r.id, b);

  const l = LANG_OK(lang);
  const start = Number(when) || Date.now() + 3600e3;
  const dur = num(durationMin, 0, 1440);
  const tz = 'Asia/Ho_Chi_Minh';
  const url = `${originOf(req.headers)}/r/${r.id}`;
  const title = (r.title || 'Cuộc họp PolyMeet').slice(0, 120);
  const whenTxt = new Date(start).toLocaleString(l === 'vi' ? 'vi-VN' : 'en-GB', { timeZone: tz, dateStyle: 'full', timeStyle: 'short' });
  const safeNote = esc(clip(note, 1000));
  const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:560px">
    <h2 style="margin:0 0 4px">${esc(title)}</h2>
    <p style="color:#555;margin:0 0 14px">${l === 'vi' ? 'Bạn được mời tham gia cuộc họp trực tuyến trên PolyMeet.' : 'You are invited to an online meeting on PolyMeet.'}</p>
    <table cellpadding="6" style="border-collapse:collapse;font-size:14px">
      <tr><td><b>${l === 'vi' ? 'Thời gian' : 'Time'}</b></td><td>${esc(whenTxt)}</td></tr>
      ${dur > 0 ? `<tr><td><b>${l === 'vi' ? 'Thời lượng' : 'Duration'}</b></td><td>${dur} ${l === 'vi' ? 'phút' : 'min'}</td></tr>` : ''}
      <tr><td><b>${l === 'vi' ? 'Phòng' : 'Room'}</b></td><td><code>${esc(r.id)}</code></td></tr>
    </table>
    ${safeNote ? `<p style="margin:12px 0;white-space:pre-wrap">${safeNote}</p>` : ''}
    <p style="margin:18px 0"><a href="${esc(url)}" style="background:#ff8a00;color:#fff;padding:11px 20px;border-radius:10px;text-decoration:none;font-weight:600">${l === 'vi' ? 'Vào phòng họp' : 'Join the meeting'}</a></p>
    <p style="color:#888;font-size:12px">${esc(url)}</p>
    <p style="color:#aaa;font-size:11px">${l === 'vi' ? 'Tệp đính kèm .ics giúp thêm vào lịch và nhắc trước 10 phút.' : 'The attached .ics adds it to your calendar with a 10-minute reminder.'}</p>
  </div>`;
  const ics = buildIcs({ uid: `${r.id}-${start}@polymeet`, title, desc: clip(note, 500), url, start, durMin: dur, tz });
  let sent = 0; const errors = [];
  for (const to of list) {
    try { await minutes.sendMail({ to, subject: `${l === 'vi' ? 'Lời mời họp' : 'Meeting invite'}: ${title}`, html, attachments: [{ filename: 'polymeet.ics', content: Buffer.from(ics, 'utf8'), contentType: 'text/calendar' }] }); sent++; bump('mail'); }
    catch (e) { errors.push(String(e.message).slice(0, 120)); }
  }
  const zdata = { title, time: new Date(start).toLocaleString('vi-VN', { timeZone: tz, hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' }), link: url, name: '' };
  for (const ph of tels) {
    try { await zalo.send('invite', ph, zdata); sent++; bump('zalo'); }
    catch (e) { errors.push(String(e.message).slice(0, 120)); }
  }
  // nhắc lịch trước giờ họp (email + Zalo)
  const rm = num(remindMin, 0, 1440);
  if (rm > 0 && start - rm * 60e3 > Date.now()) {
    const all = (db.get('reminders', []) || []).filter((x) => !x.done && x.start > Date.now() - 864e5).slice(-500);
    all.push({ id: rid(8), roomId: r.id, title, url, start, at: start - rm * 60e3, emails: list, phones: tels, lang: l, done: false });
    db.set('reminders', all).catch(() => {});
  }
  res.json({ ok: true, sent, failed: list.length + tels.length - sent, errors: errors.slice(0, 3) });
});

// ---------- Nhắc việc & nhắc lịch họp (chạy mỗi phút) ----------
const DUE_HOUR = '17:00'; // hạn trong ngày tính đến 17 giờ (giờ Việt Nam)
const dueFromDate = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? Date.parse(`${d}T${DUE_HOUR}:00+07:00`) : 0);
const fmtVN = (ts) => new Date(ts).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
async function remindTask(r, tk, overdue) {
  const url = `${PUBLIC_ORIGIN || `http://localhost:${PORT}`}/r/${r.id}`;
  const subj = overdue ? `Việc đã quá hạn: ${tk.task}` : `Nhắc việc sắp đến hạn: ${tk.task}`;
  const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:560px">
    <h3 style="margin:0 0 8px">${overdue ? 'Việc đã quá hạn' : 'Việc sắp đến hạn'}</h3>
    <p style="margin:0 0 6px"><b>${esc(tk.task)}</b></p>
    <p style="color:#555;margin:0 0 6px">Người phụ trách: ${esc(tk.owner || '—')} · Hạn: ${esc(tk.dueAt ? fmtVN(tk.dueAt) : tk.deadline || '—')}</p>
    <p style="color:#555;margin:0 0 14px">Từ cuộc họp: ${esc(r.title || r.id)}</p>
    <p><a href="${esc(url)}" style="background:#ff8a00;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">Mở phòng họp</a></p>
  </div>`;
  let ok = false;
  if (tk.email && minutes.mailProvider()) { try { await minutes.sendMail({ to: tk.email, subject: `[PolyMeet] ${subj}`, html }); bump('mail'); ok = true; } catch (e) { console.log(`Nhắc việc email lỗi: ${String(e.message).slice(0, 160)}`); } }
  if (tk.phone && zalo.available('task')) {
    try { await zalo.send('task', tk.phone, { name: tk.owner || '', task: tk.task, deadline: tk.dueAt ? fmtVN(tk.dueAt) : tk.deadline || '', title: r.title || r.id, link: url }); bump('zalo'); ok = true; }
    catch (e) { console.log(`Nhắc việc Zalo lỗi: ${String(e.message).slice(0, 160)}`); }
  }
  return ok;
}
let reminding = false;
setInterval(async () => {
  if (reminding) return; reminding = true;
  try {
    const now = Date.now();
    for (const r of rooms.values()) {
      let changed = false;
      for (const tk of r.tasks || []) {
        if (tk.done || !tk.dueAt || (!tk.email && !tk.phone)) continue;
        if (!tk.remindedAt && tk.dueAt - now < 24 * 3600e3 && tk.dueAt > now) { tk.remindedAt = now; changed = true; if (await remindTask(r, tk, false)) io.to(r.id).emit('tasks', r.tasks); }
        else if (!tk.overdueAt && now > tk.dueAt) { tk.overdueAt = now; changed = true; await remindTask(r, tk, true); }
      }
      if (changed) { saveRoom(r); io.to(r.id).emit('tasks', r.tasks); }
    }
    const list = db.get('reminders', []) || [];
    const due = list.filter((x) => !x.done && x.at <= now && x.start > now - 15 * 60e3);
    for (const x of due) {
      x.done = true;
      const whenTxt = fmtVN(x.start);
      const html = `<div style="font-family:system-ui,Segoe UI,Arial,sans-serif;max-width:560px"><h3 style="margin:0 0 6px">${x.lang === 'vi' ? 'Sắp đến giờ họp' : 'Your meeting starts soon'}</h3><p style="margin:0 0 4px"><b>${esc(x.title)}</b></p><p style="color:#555;margin:0 0 14px">${esc(whenTxt)}</p><p><a href="${esc(x.url)}" style="background:#ff8a00;color:#fff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600">${x.lang === 'vi' ? 'Vào phòng họp' : 'Join the meeting'}</a></p></div>`;
      for (const to of x.emails || []) { try { await minutes.sendMail({ to, subject: `${x.lang === 'vi' ? 'Nhắc lịch họp' : 'Meeting reminder'}: ${x.title}`, html }); bump('mail'); } catch { /* bỏ qua */ } }
      for (const ph of x.phones || []) { try { await zalo.send('remind', ph, { title: x.title, time: whenTxt, link: x.url, name: '' }); bump('zalo'); } catch (e) { console.log(`Nhắc lịch Zalo lỗi: ${String(e.message).slice(0, 160)}`); } }
    }
    if (due.length) await db.set('reminders', list.filter((x) => !x.done || x.start > now - 864e5)).catch(() => {});
  } finally { reminding = false; }
}, 60e3).unref();

app.get('/healthz', (_req, res) => res.type('text/plain').send('ok'));
// Máy chủ kết nối cuộc gọi. STUN chỉ giúp hai máy tìm nhau; khi mạng hai bên chặn nối thẳng (4G, mạng công ty) thì cần TURN trung chuyển.
// Cloudflare: cấp mật khẩu TURN ngắn hạn qua API. Hoặc tự khai báo một máy chủ TURN cố định (TURN_URLS cách nhau bằng dấu phẩy).
const STUN = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
let iceCache = { at: 0, key: '', list: null };
async function iceServers() {
  const env = process.env, key = [env.CF_TURN_KEY_ID, env.CF_TURN_API_TOKEN, env.TURN_URLS, env.TURN_USERNAME].join('|');
  if (iceCache.list && iceCache.key === key && Date.now() - iceCache.at < 6 * 3600e3) return iceCache.list;
  const list = [STUN];
  if (env.CF_TURN_KEY_ID && env.CF_TURN_API_TOKEN) {
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(env.CF_TURN_KEY_ID)}/credentials/generate-ice-servers`, {
        method: 'POST', headers: { Authorization: `Bearer ${env.CF_TURN_API_TOKEN}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ttl: 86400 }), signal: AbortSignal.timeout(6000),
      });
      const j = await r.json().catch(() => ({}));
      const got = Array.isArray(j.iceServers) ? j.iceServers : j.iceServers ? [j.iceServers] : [];
      if (r.ok && got.length) list.push(...got.filter((x) => x && x.urls));
      else console.log(`Cloudflare TURN lỗi ${r.status}`);
    } catch (e) { console.log(`Cloudflare TURN lỗi: ${String(e.message).slice(0, 120)}`); }
  }
  if (env.TURN_URLS) list.push({ urls: env.TURN_URLS.split(',').map((u) => u.trim()).filter(Boolean), username: env.TURN_USERNAME || undefined, credential: env.TURN_CREDENTIAL || undefined });
  iceCache = { at: list.length > 1 ? Date.now() : Date.now() - 5.5 * 3600e3, key, list }; // lỗi thì 30 phút sau thử lại
  return list;
}
// ---------- Máy chủ trung gian Cloudflare Realtime (SFU) ----------
// Mỗi người gửi một luồng tiếng + hình lên Cloudflare, Cloudflare phát lại cho từng người trong phòng.
// Khóa ứng dụng chỉ nằm ở máy chủ: trình duyệt nhờ máy chủ gọi Cloudflare qua kết nối của phòng.
const sfuOn = () => !!(process.env.CF_SFU_APP_ID && process.env.CF_SFU_APP_TOKEN);
async function sfuApi(pathPart, method, body) {
  const r = await fetch(`https://rtc.live.cloudflare.com/v1/apps/${encodeURIComponent(process.env.CF_SFU_APP_ID)}/${pathPart}`, {
    method, headers: { Authorization: `Bearer ${process.env.CF_SFU_APP_TOKEN}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(12000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errorCode) throw new Error(`${r.status} ${j.errorCode || ''} ${j.errorDescription || ''}`.trim().slice(0, 160));
  return j;
}
const sdpOk = (d) => d && (d.type === 'offer' || d.type === 'answer') && typeof d.sdp === 'string' && d.sdp.length < 200000 ? { type: d.type, sdp: d.sdp } : null;
// Mật khẩu TURN chỉ cấp cho người đã vào phòng (qua kết nối của phòng), để người ngoài không dùng ké dung lượng
app.get('/api/config', (req, res) => res.json({ geo: geo.guess(req.headers, clientIp(req.headers, req.socket.remoteAddress), LANG_NAMES), languages: LANG_NAMES, maxFileMb: MAX_FILE_MB, translate: providers, tts: tts.provider, stt: stt.provider(), minutes: minutes.available(), mail: !!minutes.mailProvider(), zalo: zalo.available('invite') }));
const cleanInfo = (b) => ({ company: clip(b?.company, 80).trim(), organizer: clip(b?.organizer, 60).trim(), desc: clip(b?.desc, 600).trim() });
app.post('/api/rooms', (req, res) => {
  // chỉ tạo cuộc họp từ trang gốc, không tạo từ bên trong một link họp
  if (/^https?:\/\/[^/]+\/r\//.test(req.headers.referer || '')) return res.status(403).json({ error: 'home_only' });
  const cap = adminSettings().maxRooms;
  if (cap > 0 && [...rooms.values()].filter((r) => r.meeting).length >= cap) return res.status(429).json({ error: 'Đã đạt số phòng họp tối đa, thử lại sau' });
  // tên cuộc họp bắt buộc; công ty, người tổ chức, mô tả tùy chọn
  const title = clip(req.body?.title, 60).trim();
  if (!title) return res.status(400).json({ error: 'title_required' });
  const made = createRoom(), r = rooms.get(made.id);
  r.title = title; r.info = cleanInfo(req.body); saveRoom(r);
  res.json(made);
});
app.get('/api/rooms/:id', async (req, res) => {
  const r = await loadRoom(req.params.id);
  if (!r) return res.status(404).json({ error: 'notfound' });
  res.json({ id: r.id, title: r.title, info: r.info || null });
});

// Giọng đọc AI (stream mp3)
app.get('/api/tts', (req, res) => {
  if (!tts.provider) return res.status(404).json({ error: 'no_tts' });
  if (!authed(req)) return res.status(401).json({ error: 'unauthorized' });
  const text = clip(req.query.text, 600).trim();
  if (!text) return res.status(400).end();
  tts.handle(req, res, { text, lang: validLang(req.query.lang), gender: req.query.g === 'm' ? 'm' : 'f', slot: Number(req.query.s) || 0 });
});

// Chuỗi giao diện: en/vi có sẵn, ngôn ngữ khác dịch tự động 1 lần rồi lưu
const EN_DICT = () => JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'i18n', 'en.json'), 'utf8'));
const i18nJobs = new Map();
// Giao diện các ngôn ngữ khác: dịch một lần từ bản tiếng Anh rồi lưu lại
function knownDict(lang) { // bản đóng gói theo ứng dụng + phần máy chủ đã dịch thêm
  let own = {};
  try { own = JSON.parse(fs.readFileSync(path.join(__dirname, 'public', 'i18n', `${lang}.json`), 'utf8')); } catch { /* chưa có bản đóng gói */ }
  return { ...(savedDict(lang) || {}), ...own };
}
// bản đã dịch lưu cả trên đĩa lẫn kho bền vững: máy chủ khởi động lại không phải dịch lại từ đầu
function savedDict(lang) {
  const file = path.join(I18N_DIR, `${lang}.${I18N_TAG()}.json`);
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return db.get(`i18n:${lang}.${I18N_TAG()}`) || null; }
}
/** Luôn trả lời ngay: câu nào chưa có bản dịch thì tạm dùng tiếng Anh và dịch ngầm, không bắt khách chờ */
function uiDict(lang) {
  const en = EN_DICT(), known = knownDict(lang);
  if (Object.keys(en).some((k) => !(k in known))) buildDict(lang);
  return { ...en, ...known };
}
const i18nTried = new Map(); // ngôn ngữ -> lần dịch ngầm gần nhất
function buildDict(lang) {
  if (i18nJobs.has(lang)) return i18nJobs.get(lang);
  if (Date.now() - (i18nTried.get(lang) || 0) < 10 * 60e3) return Promise.resolve();
  i18nTried.set(lang, Date.now());
  const known = knownDict(lang), todo = Object.fromEntries(Object.entries(EN_DICT()).filter(([k]) => !(k in known)));
  const job = translateDict(todo, lang).then((d) => {
    const done = Object.fromEntries(Object.entries(d).filter(([k, v]) => v !== todo[k])); // dịch hỏng trả về nguyên tiếng Anh: bỏ qua, lần sau thử lại
    if (!Object.keys(done).length) return;
    const all = { ...(savedDict(lang) || {}), ...done };
    fs.writeFileSync(path.join(I18N_DIR, `${lang}.${I18N_TAG()}.json`), JSON.stringify(all));
    db.set(`i18n:${lang}.${I18N_TAG()}`, all).catch(() => {});
  }).catch((e) => console.log(`Dịch giao diện ${lang} lỗi: ${String(e.message).slice(0, 120)}`)).finally(() => i18nJobs.delete(lang));
  i18nJobs.set(lang, job); return job;
}
app.get('/api/i18n/:lang', (req, res) => {
  const lang = req.params.lang;
  if (!LANG_NAMES[lang]) return res.status(404).end();
  res.json(uiDict(lang));
});
async function prewarmI18n() {
  for (const lang of Object.keys(LANG_NAMES)) {
    const known = knownDict(lang); if (Object.keys(EN_DICT()).every((k) => k in known)) continue;
    await buildDict(lang);
  }
}

// ================= Quản trị (/admin) =================
const KEY_NAMES = ['GOOGLE_TRANSLATE_API_KEY', 'ANTHROPIC_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY', 'DEEPL_API_KEY', 'GMAIL_SCRIPT_URL', 'BREVO_API_KEY', 'RESEND_API_KEY', 'MAIL_FROM', 'ADMIN_EMAIL',
  'ZALO_ACCESS_TOKEN', 'ZALO_REFRESH_TOKEN', 'ZALO_APP_ID', 'ZALO_APP_SECRET', 'ZALO_TEMPLATE_INVITE', 'ZALO_TEMPLATE_REMIND', 'ZALO_TEMPLATE_TASK',
  'CF_TURN_KEY_ID', 'CF_TURN_API_TOKEN', 'TURN_URLS', 'TURN_USERNAME', 'TURN_CREDENTIAL', 'CF_SFU_APP_ID', 'CF_SFU_APP_TOKEN'];
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);

// ---- Cài đặt quản trị (lưu bền vững qua db) ----
const SETTINGS_DEFAULT = {
  durationMin: 0, warnMin: 5, // 0 = không giới hạn thời lượng
  notifyEmail: '', notify: { start: true, end: true, timeout: true, kick: false, blocked: false },
  maxPerRoom: 0, maxRooms: 0, // 0 = không giới hạn
  invites: true, inviteDailyCap: 100,
  blocked: [], // [{ type: 'name'|'ip'|'device', value, note, ts }]
  glossary: '', // từ điển thuật ngữ chung của công ty, áp dụng cho mọi phòng
};
function adminSettings() {
  const s = db.get('settings', {}) || {};
  return { ...SETTINGS_DEFAULT, ...s, notify: { ...SETTINGS_DEFAULT.notify, ...(s.notify || {}) }, blocked: Array.isArray(s.blocked) ? s.blocked : [] };
}
/** Bối cảnh dịch của phòng = từ điển thuật ngữ chung của công ty + bối cảnh riêng của phòng */
function ctxFor(r) {
  const g = (adminSettings().glossary || '').trim(), c = (r?.settings?.context || '').trim();
  const i = r?.info || {}, about = [r?.title && `Meeting: ${r.title}`, i.company && `Company: ${i.company}`, i.desc && `About: ${i.desc}`].filter(Boolean).join('\n');
  return [g && `Company glossary:\n${g}`, about, c].filter(Boolean).join('\n\n');
}
const notifyTo = () => { const s = adminSettings(); const e = (s.notifyEmail || process.env.ADMIN_EMAIL || '').trim(); return minutes.EMAIL_RE.test(e) ? e : ''; };
/** Thông báo email cho quản trị viên theo loại sự kiện đã bật trong cài đặt */
async function notifyAdmin(kind, subject, html, attachments) {
  const to = notifyTo();
  if (!to || !adminSettings().notify[kind] || !minutes.mailProvider()) return false;
  try { await minutes.sendMail({ to, subject: `[PolyMeet] ${subject}`, html, attachments }); bump('mail'); return true; }
  catch (e) { console.log(`Gửi thông báo quản trị (${kind}) lỗi: ${String(e.message).slice(0, 200)}`); return false; }
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let PUBLIC_ORIGIN = process.env.PUBLIC_URL || (process.env.RENDER_EXTERNAL_URL || '');
const originOf = (headers = {}) => {
  const host = headers['x-forwarded-host'] || headers.host;
  if (!host) return PUBLIC_ORIGIN || `http://localhost:${PORT}`;
  const proto = String(headers['x-forwarded-proto'] || '').split(',')[0].trim() || (LOCAL_HOSTS.has(host) ? 'http' : 'https');
  return `${proto}://${host}`;
};

// ---- Thống kê sử dụng theo ngày ----
const usage = {};
const today = () => new Date().toISOString().slice(0, 10);
function bump(k, n = 1) { const d = (usage[today()] ||= {}); d[k] = (d[k] || 0) + n; usageDirty = true; }
let usageDirty = false;
setInterval(() => {
  if (!usageDirty) return; usageDirty = false;
  const all = { ...(db.get('usage', {}) || {}) };
  for (const [d, v] of Object.entries(usage)) { all[d] = { ...(all[d] || {}) }; for (const [k, n] of Object.entries(v)) all[d][k] = (all[d][k] || 0) + n; delete usage[d]; }
  const keep = Object.keys(all).sort().slice(-120); // giữ 120 ngày
  db.set('usage', Object.fromEntries(keep.map((d) => [d, all[d]]))).catch(() => {});
}, 60e3).unref();

// ---- Tài khoản quản trị: mặc định admin/admin, bắt buộc đổi ở lần đăng nhập đầu ----
const pwHash = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
const DEFAULT_ACCOUNT = { user: 'admin', salt: 'polymeet-default', hash: pwHash('admin', 'polymeet-default'), mustChange: true };
const account = () => db.get('admin') || DEFAULT_ACCOUNT;
const ADMIN_COOKIE = 'pm_admin', ADMIN_TTL = 7 * 864e5;
const adminSig = (exp) => hmac(`admin:${exp}:${account().user}:${account().hash.slice(0, 16)}`).slice(0, 40);
function readCookie(headers, name) {
  for (const part of String(headers.cookie || '').split(';')) { const i = part.indexOf('='); if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim()); }
  return '';
}
function adminCookieOk(headers) {
  const [exp, sig] = readCookie(headers, ADMIN_COOKIE).split('.');
  if (!exp || !sig || Number(exp) < Date.now()) return false;
  const a = Buffer.from(sig), b = Buffer.from(adminSig(exp));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const isHttps = (req) => req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
const clientIp = (headers, addr) => String(headers['cf-connecting-ip'] || String(headers['x-forwarded-for'] || '').split(',')[0] || addr || '').trim();
const setAdminCookie = (req, res) => { const exp = Date.now() + ADMIN_TTL; res.cookie(ADMIN_COOKIE, `${exp}.${adminSig(exp)}`, { httpOnly: true, sameSite: 'strict', secure: isHttps(req), maxAge: ADMIN_TTL, path: '/' }); };
const sameOriginReq = (req) => { const o = req.headers.origin; return !o || o === `https://${req.headers.host}` || o === `http://${req.headers.host}`; };
function isLocalReq(req) {
  const ip = req.socket.remoteAddress || '';
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);
  const proxied = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-forwarded-host', 'forwarded', 'x-real-ip'].some((hd) => req.headers[hd]);
  const origin = req.headers.origin;
  return loopback && !proxied && LOCAL_HOSTS.has(String(req.headers.host || '').toLowerCase()) && (!origin || [...LOCAL_HOSTS].some((x) => origin === `http://${x}`));
}
const loginTries = new Map();
const tooMany = (ip) => { const now = Date.now(), t = (loginTries.get(ip) || []).filter((x) => now - x < 10 * 60e3); loginTries.set(ip, t); return t.length >= 10; };
app.get('/admin/login', (_req, res) => res.sendFile(path.join(__dirname, 'admin', 'login.html')));
app.use('/admin/assets', express.static(path.join(__dirname, 'admin', 'assets'), { maxAge: '1h' }));
app.post('/api/admin/login', (req, res) => {
  if (!sameOriginReq(req)) return res.status(403).end();
  const ip = clientIp(req.headers, req.socket.remoteAddress);
  if (tooMany(ip)) return res.status(429).json({ error: 'Sai quá nhiều lần, thử lại sau 10 phút' });
  const acc = account();
  const user = String(req.body?.user || '').trim().toLowerCase();
  const a = Buffer.from(pwHash(String(req.body?.password || ''), acc.salt), 'hex'), b = Buffer.from(acc.hash, 'hex');
  if (user !== acc.user || !crypto.timingSafeEqual(a, b)) { loginTries.get(ip).push(Date.now()); return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu' }); }
  loginTries.delete(ip);
  setAdminCookie(req, res);
  res.json({ ok: true, mustChange: !!acc.mustChange });
});
app.post('/api/admin/logout', (_req, res) => { res.clearCookie(ADMIN_COOKIE, { path: '/' }); res.json({ ok: true }); });

/** Bảo vệ khu quản trị: máy chạy server (localhost) vào thẳng; nơi khác phải đăng nhập */
function adminOnly(req, res, next) {
  if (isLocalReq(req)) return next();
  if (!sameOriginReq(req)) return res.status(403).end();
  const html = req.method === 'GET' && String(req.headers.accept || '').includes('text/html');
  if (!adminCookieOk(req.headers)) {
    if (html) return res.redirect(302, '/admin/login?next=' + encodeURIComponent(req.originalUrl));
    return res.status(401).json({ error: 'Phiên đăng nhập quản trị đã hết, hãy đăng nhập lại' });
  }
  // đang dùng mật khẩu mặc định -> chỉ cho phép đổi mật khẩu
  if (account().mustChange && !['/api/admin/account', '/api/admin/me'].includes(req.path)) {
    if (html) return res.redirect(302, '/admin/login?change=1');
    return res.status(403).json({ error: 'mustChange' });
  }
  next();
}
const localOnly = adminOnly; // tên cũ
app.get('/api/admin/me', adminOnly, (req, res) => res.json({ user: account().user, mustChange: !!account().mustChange && !isLocalReq(req), local: isLocalReq(req), storage: db.mode() }));
app.post('/api/admin/account', adminOnly, async (req, res) => {
  const acc = account();
  const { current = '', user = acc.user, password = '' } = req.body || {};
  const ip = clientIp(req.headers, req.socket.remoteAddress);
  if (tooMany(ip)) return res.status(429).json({ error: 'Sai quá nhiều lần, thử lại sau 10 phút' });
  // Lần đổi đầu (tài khoản mặc định, mustChange) không cần nhập lại mật khẩu hiện tại — người dùng vừa đăng nhập để có phiên.
  // Các lần đổi sau (từ xa) phải xác thực mật khẩu hiện tại.
  if (!isLocalReq(req) && !acc.mustChange && pwHash(current, acc.salt) !== acc.hash) { loginTries.get(ip).push(Date.now()); return res.status(401).json({ error: 'Mật khẩu hiện tại không đúng' }); }
  const u = String(user).trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(u)) return res.status(400).json({ error: 'Tên đăng nhập 3–32 ký tự: chữ thường, số, . _ -' });
  const pw = String(password);
  if (pw.length < 8) return res.status(400).json({ error: 'Mật khẩu mới phải có ít nhất 8 ký tự' });
  const weak = new Set(['admin', 'password', 'matkhau', '12345678', '123456789', '1234567890', 'qwertyui', 'adminadmin', 'polymeet']);
  if (weak.has(pw.toLowerCase()) || pw.toLowerCase() === u || /^(.)\1+$/.test(pw)) return res.status(400).json({ error: 'Mật khẩu quá dễ đoán, hãy chọn mật khẩu khác' });
  const salt = rid(16);
  try { await db.set('admin', { user: u, salt, hash: pwHash(pw, salt), mustChange: false, changedAt: Date.now() }); }
  catch (e) { return res.status(500).json({ error: `Không lưu được: ${String(e.message).slice(0, 120)}` }); }
  setAdminCookie(req, res); // phiên cũ ở nơi khác bị đăng xuất (chữ ký đổi theo mật khẩu)
  res.json({ ok: true, user: u });
});

// ---- Khóa API nhập qua trang quản trị: lưu mã hoá trong db để không mất khi khởi động lại ----
const keyCipher = () => crypto.createHash('sha256').update(`${ROOM_SECRET}:keys`).digest();
function sealKeys(obj) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', keyCipher(), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: enc.toString('base64') };
}
function openKeys(box) {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', keyCipher(), Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    return JSON.parse(Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8'));
  } catch { return {}; }
}
const keyHint = (v) => (v ? `••••${v.slice(-4)}` : '');
function keyStatus() {
  return {
    keys: Object.fromEntries(KEY_NAMES.map((k) => [k, { set: !!process.env[k], hint: keyHint(process.env[k] || '') }])),
    translate: providers, tts: tts.provider, ephemeral: !!process.env.RENDER && db.mode() !== 'supabase', storage: db.mode(),
  };
}
function writeEnv(updates) {
  let lines = fs.existsSync(ENV_FILE) ? fs.readFileSync(ENV_FILE, 'utf8').split(/\r?\n/) : [];
  for (const [k, v] of Object.entries(updates)) {
    const i = lines.findIndex((l) => l.startsWith(`${k}=`));
    if (i >= 0) lines[i] = `${k}=${v}`; else lines.push(`${k}=${v}`);
  }
  fs.writeFileSync(ENV_FILE, lines.join('\n').replace(/\n*$/, '\n'), { mode: 0o600 });
}
app.get('/admin', localOnly, (_req, res) => res.sendFile(path.join(__dirname, 'admin', 'app.html')));
// địa chỉ cũ -> mục tương ứng trong trang quản trị mới
app.get('/admin/keys', localOnly, (_req, res) => res.redirect('/admin#/khoa-api'));
app.get('/api/admin/gmail-script', localOnly, (_req, res) => res.type('text/plain').send(minutes.gmailScript(process.env.GMAIL_SCRIPT_SECRET)));
app.post('/api/admin/test-mail', localOnly, async (req, res) => {
  const to = String(req.body?.to || process.env.ADMIN_EMAIL || '').trim();
  if (!minutes.EMAIL_RE.test(to)) return res.status(400).json({ error: 'Nhập email nhận thư thử' });
  try { await minutes.sendMail({ to, subject: 'PolyMeet: thử gửi email', html: '<p>Email biên bản của PolyMeet đã hoạt động.</p>' }); res.json({ ok: true, via: minutes.mailProvider() }); }
  catch (e) { res.status(502).json({ error: e.message }); }
});
app.get('/api/admin/keys', localOnly, (_req, res) => res.json(keyStatus()));
app.post('/api/admin/keys', localOnly, (req, res) => {
  const { set = {}, clear = [] } = req.body || {};
  const updates = {};
  for (const [k, v] of Object.entries(set)) {
    const val = String(v || '').trim();
    if (!KEY_NAMES.includes(k) || !val) continue;
    if (val.length > (k.startsWith('ZALO_') ? 3000 : 400) || /[\s"'`]/.test(val)) return res.status(400).json({ error: `Khóa ${k} không hợp lệ (có khoảng trắng hoặc ký tự lạ)` });
    updates[k] = val;
  }
  for (const k of clear) if (KEY_NAMES.includes(k)) updates[k] = '';
  saveKeys(updates);
  res.json(keyStatus());
});
function saveKeys(updates) {
  if (db.mode() === 'supabase') {
    const saved = { ...openKeys(db.get('keys') || { iv: '', tag: '', data: '' }) };
    for (const [k, v] of Object.entries(updates)) { if (v) saved[k] = v; else delete saved[k]; }
    db.set('keys', Object.keys(saved).length ? sealKeys(saved) : null).catch((e) => console.log(`Lưu khóa vào Supabase lỗi: ${e.message}`));
  } else writeEnv(updates);
  for (const [k, v] of Object.entries(updates)) process.env[k] = v || PLATFORM_ENV[k] || '';
  reloadKeys(); tts.reload();
  console.log(`Đã cập nhật khóa: ${Object.keys(updates).join(', ') || '(không đổi)'} · dịch nhanh ${providers.fast} · chuẩn ${providers.quality} · giọng ${tts.provider || 'trình duyệt'}`);
  if (providers.paid) setTimeout(prewarmI18n, 1000);
}
zalo.setTokenSaver((t) => saveKeys(t));
// Thử khóa: dịch một câu bằng từng chế độ và tổng hợp một câu giọng đọc, đo thời gian
app.post('/api/admin/test', localOnly, async (_req, res) => {
  const out = {};
  // số đơn hàng ngẫu nhiên để câu luôn mới (không lấy từ bộ nhớ đệm) -> đo đúng tốc độ thật
  const n = 1000 + Math.floor(Math.random() * 9000);
  const samples = {
    fast: `Đơn hàng số ${n} đã bao gồm phí vận chuyển đến cảng Busan.`,
    quality: `Nếu anh xác nhận đơn hàng số ${n} trong tuần này, chúng tôi có thể giao sớm hơn.`,
  };
  for (const mode of ['fast', 'quality']) {
    const t0 = Date.now();
    try { out[mode] = { text: await translate(samples[mode], 'vi', 'en', { mode }), provider: providers[mode] }; out[mode].ms = Date.now() - t0; }
    catch (e) { out[mode] = { error: String(e.message).slice(0, 160), provider: providers[mode] }; }
  }
  if (tts.provider) {
    const t0 = Date.now();
    try {
      const r = await tts.synth('Xin chào, đây là giọng đọc thử.', 'vi', 'f', 0);
      if (!r.ok) throw new Error(`${r.status}: ${(await r.text()).slice(0, 140)}`);
      const reader = r.body.getReader(); await reader.read(); const firstByte = Date.now() - t0; reader.cancel().catch(() => {});
      out.tts = { ms: firstByte, provider: tts.provider };
    } catch (e) { out.tts = { error: String(e.message).slice(0, 160), provider: tts.provider }; }
  } else out.tts = { provider: null };
  res.json(out);
});

// ---------- Biên bản: tải Word, đăng ký nhận qua email ----------
const LANG_OK = (l) => (LANG_NAMES[l] ? l : 'vi');
app.get('/api/minutes/docx', async (req, res) => {
  const s = tokens.get(String(req.query.t || ''));
  const r = s && rooms.get(s.roomId);
  if (!r) return res.status(401).json({ error: 'unauthorized' });
  if (!r.meeting) return res.status(404).json({ error: 'nomeeting' });
  try {
    const lang = LANG_OK(req.query.lang);
    const { minutes: mn, meta } = await liveMinutes(r, lang, false);
    const buf = await minutes.buildDocx({ minutes: mn, meta, lang });
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.set('Content-Disposition', `attachment; filename="${docName({ ...meta, id: r.meeting.id }, lang)}"`);
    res.send(buf);
  } catch (e) { res.status(e.code === 'empty' ? 409 : 500).json({ error: e.code || 'fail' }); }
});
const mailBudget = new Map(); // ip -> { n, t }
app.post('/api/minutes/email', async (req, res) => {
  const { room: id, meeting, uid, mkey, email, lang } = req.body || {};
  const ip = req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for']?.split(',')[0] || req.socket.remoteAddress;
  const b = mailBudget.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - b.t > 3600e3) { b.n = 0; b.t = Date.now(); }
  if (++b.n > 10) return res.status(429).json({ error: 'rate' });
  mailBudget.set(ip, b);
  const to = String(email || '').trim().toLowerCase();
  if (!minutes.EMAIL_RE.test(to)) return res.status(400).json({ error: 'email' });
  if (!meeting || typeof mkey !== 'string' || mkey !== mkeyFor(String(meeting), String(uid))) return res.status(403).json({ error: 'forbidden' });
  if (!minutes.mailProvider()) return res.status(503).json({ error: 'nomail' });
  const l = LANG_OK(lang);
  const r = rooms.get(String(id));
  if (r?.meeting?.id === meeting) { // phiên còn diễn ra -> gửi khi kết thúc
    const list = r.meeting.subscribers;
    if (!list.some((x) => x.email === to) && list.length < 200) list.push({ email: to, lang: l, uid: String(uid) });
    saveRoom(r);
    return res.json({ ok: true, when: 'end' });
  }
  const a = await readArchive(meeting);
  if (!a) return res.status(404).json({ error: 'nomeeting' });
  try {
    await mailMinutes(a, to, l);
    (a.subscribers ||= []).push({ email: to, lang: l, uid: String(uid), sent: Date.now(), late: true }); writeArchive(a);
    res.json({ ok: true, when: 'now' });
  }
  catch (e) { console.log(`Gửi biên bản lỗi: ${String(e.message).slice(0, 200)}`); res.status(502).json({ error: e.code || 'send' }); }
});

// ---------- Bảng điều khiển & quản trị cuộc họp ----------
app.get('/admin/dashboard', adminOnly, (_req, res) => res.redirect('/admin#/tong-quan'));
app.get('/api/admin/dashboard', adminOnly, (req, res) => {
  PUBLIC_ORIGIN = PUBLIC_ORIGIN || originOf(req.headers);
  const live = liveMeetings();
  res.json({
    now: Date.now(), meetings: live,
    totals: { meetings: live.length, people: live.reduce((a, m) => a + m.count, 0), waiting: live.reduce((a, m) => a + m.waiting, 0) },
    rooms: rooms.size, devices: [...devices.values()].filter((d) => d.sockets.size).length,
  });
});
// Hành động của quản trị lên một cuộc họp đang diễn ra
app.post('/api/admin/meeting/:id/:action', adminOnly, (req, res) => {
  const r = rooms.get(String(req.params.id));
  if (!r || !r.meeting) return res.status(404).json({ error: 'Phòng không còn họp' });
  const R = rt(r.id);
  switch (req.params.action) {
    case 'extend': { const min = num(req.body?.min, 1, 600); return res.json({ ok: true, endsAt: extendMeeting(r, min) }); }
    case 'setLimit': { const min = num(req.body?.min, 0, 600); r.limitMin = min; r.meeting.limitMin = min; r.meeting.endsAt = min > 0 ? r.meeting.startedAt + min * 60e3 : 0; saveRoom(r); armMeetingClock(r); io.to(r.id).emit('meeting-clock', { endsAt: r.meeting.endsAt }); return res.json({ ok: true, endsAt: r.meeting.endsAt }); }
    case 'lock': r.settings.locked = !!req.body?.on; saveRoom(r); io.to(r.id).emit('room', { ...publicRoom(r), by: 'PolyMeet', changed: ['locked'] }); return res.json({ ok: true, locked: r.settings.locked });
    case 'end':
      io.to(r.id).emit('meeting-ended', { by: 'PolyMeet' }); endMeeting(r);
      setTimeout(() => { for (const u of [...R.users.values()]) io.sockets.sockets.get(u.id)?.disconnect(true); }, 1200);
      return res.json({ ok: true });
    default: return res.status(400).json({ error: 'Hành động không hợp lệ' });
  }
});

// ---------- Quản lý từng phòng / cuộc họp ----------
const ADMIN_ACTOR = { id: null, name: 'Quản trị viên', role: 'host', admin: true };
function roomSummary(r) {
  const R = rt(r.id), m = r.meeting, users = activeUsers(R);
  const lastMsg = r.messages.length ? r.messages[r.messages.length - 1].ts : 0;
  return {
    id: r.id, title: r.title || '', createdAt: r.createdAt || 0, live: !!m,
    startedAt: m?.startedAt || 0, endsAt: m?.endsAt || 0, limitMin: m?.limitMin || 0,
    count: users.length, inCall: users.filter((u) => u.inCall).length, waiting: R.waiting.size,
    hostOnline: users.some((u) => u.role === 'host'), observers: R.observers.size,
    locked: !!r.settings.locked, lobby: !!r.settings.lobby,
    members: Object.keys(r.admitted || {}).length, banned: (r.banned || []).length,
    messages: m ? r.messages.filter((x) => x.ts >= m.startedAt && x.type !== 'system').length : 0,
    lastActive: Math.max(lastMsg, m?.startedAt || 0, r.createdAt || 0),
  };
}
const adminRoom = (req, res) => {
  const r = rooms.get(String(req.params.id));
  if (!r) { res.status(404).json({ error: 'Không tìm thấy phòng' }); return null; }
  r.settings = { ...DEFAULT_SETTINGS, ...r.settings };
  return r;
};
app.get('/api/admin/rooms', adminOnly, (req, res) => {
  PUBLIC_ORIGIN = PUBLIC_ORIGIN || originOf(req.headers);
  const list = [...rooms.values()].map(roomSummary).sort((a, b) => (b.live - a.live) || (b.lastActive - a.lastActive));
  const live = list.filter((x) => x.live);
  const day = today();
  res.json({
    now: Date.now(), rooms: list,
    totals: {
      live: live.length, people: live.reduce((a, x) => a + x.count, 0), waiting: list.reduce((a, x) => a + x.waiting, 0),
      rooms: list.length, devices: [...devices.values()].filter((d) => d.sockets.size).length,
      today: ((db.get('usage', {}) || {})[day]?.meetings || 0) + (usage[day]?.meetings || 0),
      endingSoon: live.filter((x) => x.endsAt && x.endsAt - Date.now() < adminSettings().warnMin * 60e3).length,
    },
    system: { warnMin: adminSettings().warnMin, storage: db.mode(), mail: minutes.mailProvider() || null, translate: providers, tts: tts.provider || null, minutes: !!minutes.available() },
  });
});
app.post('/api/admin/rooms/create', adminOnly, (req, res) => {
  const { id } = createRoom();
  const r = rooms.get(id);
  r.title = clip(req.body?.title, 60).trim(); saveRoom(r);
  res.json({ ok: true, id });
});
app.get('/api/admin/room/:id', adminOnly, (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  PUBLIC_ORIGIN = PUBLIC_ORIGIN || originOf(req.headers);
  const R = rt(r.id), m = r.meeting;
  const msgs = (m ? r.messages.filter((x) => x.ts >= m.startedAt) : r.messages).slice(-300), qlog = cards.logOf(r, msgs);
  res.json({
    now: Date.now(), summary: roomSummary(r), link: meetingLink(r), settings: r.settings, spotlight: r.spotlight || null,
    users: activeUsers(R).map((u) => ({
      id: u.id, uid: u.uid, name: u.name, lang: u.lang, role: u.role, color: u.color, mic: !!u.mic, cam: !!u.cam, screen: !!u.screen,
      hand: !!u.hand, inCall: !!u.inCall, micLocked: !!u.micLocked, joinedAt: u.joinedAt || 0, did: u.did || '', ip: u.ip || '',
    })),
    waiting: [...R.waiting.values()].map(({ id, name, lang, ts, rejoin, did, ip }) => ({ id, name, lang, ts, rejoin: !!rejoin, did: did || '', ip: ip || '' })),
    meeting: m ? {
      id: m.id, startedAt: m.startedAt, endsAt: m.endsAt || 0, limitMin: m.limitMin || 0, tz: m.tz,
      participants: Object.values(m.participants || {}).map((p) => ({ name: p.name, lang: p.lang, role: p.role, firstTs: p.firstTs })),
      speech: (m.speech || []).slice(-300), speechCount: (m.speech || []).length, subscribers: (m.subscribers || []).length,
    } : null,
    messages: msgs.map((x) => ({
      id: x.id, type: x.type, kind: x.kind || null, ts: x.ts, name: x.name, color: x.color || null, lang: x.lang || null,
      text: makeCards.cardText(x, qlog[x.id]), file: x.file ? { name: x.file.name, url: x.file.url, size: x.file.size } : null,
      dm: !!x.dm, toName: x.toName || null, deleted: !!x.deleted, delBy: x.delBy || null,
    })),
    members: Object.values(r.admitted || {}).map((a) => ({ name: a.name, role: a.role || 'guest', left: !!a.left, leftAt: a.leftAt || 0 })),
  });
});
const ADMIN_MOD_ACTIONS = new Set(['admit', 'deny', 'kick', 'mute', 'unlockMic', 'askUnmute', 'stopCam', 'stopScreen', 'lowerHand', 'lowerAll', 'removeFromCall', 'muteAll', 'spotlight', 'cohost', 'endCall']);
app.post('/api/admin/room/:id/mod', adminOnly, (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  const { action, target = null, value = null } = req.body || {};
  if (!ADMIN_MOD_ACTIONS.has(action)) return res.status(400).json({ error: 'Thao tác không hợp lệ' });
  const ok = modAction(r, ADMIN_ACTOR, action, target, value);
  if (!ok) return res.status(409).json({ error: 'Không thực hiện được (người này có thể đã rời phòng)' });
  res.json({ ok: true });
});
app.post('/api/admin/room/:id/settings', adminOnly, (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  const b = req.body || {}, patch = {};
  for (const k of ROOM_FLAGS) if (k in b) patch[k] = !!b[k];
  if ('title' in b) patch.title = String(b.title || '');
  if ('context' in b) patch.context = String(b.context || '');
  if (!Object.keys(patch).length) return res.status(400).json({ error: 'Không có thay đổi' });
  applyRoomSettings(r, ADMIN_ACTOR.name, patch);
  res.json({ ok: true, settings: r.settings, title: r.title });
});
app.post('/api/admin/room/:id/announce', adminOnly, (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  const text = clip(req.body?.text, 500).trim();
  if (!text) return res.status(400).json({ error: 'Nhập nội dung thông báo' });
  io.to(r.id).emit('note', { kind: 'admin', text, by: ADMIN_ACTOR.name });
  res.json({ ok: true, sent: rt(r.id).users.size });
});
app.post('/api/admin/room/:id/block', adminOnly, async (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  const R = rt(r.id), { target, type } = req.body || {};
  const u = R.users.get(target) || R.waiting.get(target);
  if (!u) return res.status(404).json({ error: 'Người này không còn trong phòng' });
  if (!['name', 'device', 'ip'].includes(type)) return res.status(400).json({ error: 'Chọn cách chặn' });
  const value = type === 'name' ? u.name : type === 'device' ? u.did : u.ip;
  if (!value) return res.status(400).json({ error: type === 'device' ? 'Không có mã thiết bị của người này' : 'Không có địa chỉ IP của người này' });
  const s = adminSettings();
  if (!s.blocked.some((x) => x.type === type && x.value.toLowerCase() === String(value).toLowerCase())) {
    s.blocked.unshift({ type, value: String(value), note: `${u.name} · phòng ${r.title || r.id}`, ts: Date.now() });
    try { await db.set('settings', s); } catch (e) { return res.status(500).json({ error: String(e.message).slice(0, 160) }); }
  }
  if (R.users.has(target)) modAction(r, ADMIN_ACTOR, 'kick', target); else modAction(r, ADMIN_ACTOR, 'deny', target);
  res.json({ ok: true });
});
app.post('/api/admin/room/:id/delete-msg', adminOnly, (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  const m = r.messages.find((x) => x.id === req.body?.id);
  if (!m || m.type === 'system' || m.deleted) return res.status(404).json({ error: 'Không tìm thấy tin nhắn' });
  Object.assign(m, { deleted: true, text: '', file: null, translations: {}, reactions: {}, mentions: [], delBy: ADMIN_ACTOR.name });
  cards.drop(r, m);
  delete r.annotations?.[m.id];
  const pi = r.pins.indexOf(m.id);
  if (pi >= 0) { r.pins.splice(pi, 1); io.to(r.id).emit('pins', { pins: r.pins, by: ADMIN_ACTOR.name, pinned: false }); }
  saveRoom(r);
  emitFor(r.id, m, 'msg-deleted', { id: m.id, delBy: m.delBy });
  res.json({ ok: true });
});
app.post('/api/admin/room/:id/unban', adminOnly, (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  const n = r.banned.length; r.banned = []; saveRoom(r);
  res.json({ ok: true, cleared: n });
});
app.get('/api/admin/room/:id/host-link', adminOnly, (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  if (r.hostKeyHash !== sha(hostKeyFor(r.id))) return res.status(409).json({ error: 'Phòng này không hỗ trợ vào với quyền chủ phòng' });
  res.json({ url: `${originOf(req.headers)}/r/${r.id}#host=${hostKeyFor(r.id)}` });
});
app.post('/api/admin/room/:id/delete', adminOnly, (req, res) => {
  const r = adminRoom(req, res); if (!r) return;
  const R = rt(r.id);
  if (r.meeting) { io.to(r.id).emit('meeting-ended', { by: ADMIN_ACTOR.name }); endMeeting(r); }
  clearClock(r.id);
  for (const wid of R.waiting.keys()) io.to(wid).emit('denied', { by: ADMIN_ACTOR.name });
  setTimeout(() => { for (const sid of [...R.users.keys(), ...R.waiting.keys()]) io.sockets.sockets.get(sid)?.disconnect(true); runtime.delete(r.id); }, 1500);
  rooms.delete(r.id); essSaved.delete(r.id); db.set(`room:${r.id}`, null).catch(() => {});
  clearTimeout(chatTimers.get(r.id)); chatTimers.delete(r.id); db.set(`chat:${r.id}`, null).catch(() => {});
  clearTimeout(saveTimers.get(r.id));
  fs.unlink(path.join(ROOMS_DIR, `${r.id}.json`), () => {});
  res.json({ ok: true });
});

// ---------- Cài đặt quản trị ----------
app.get('/api/admin/settings', adminOnly, (_req, res) => res.json({ ...adminSettings(), mail: !!minutes.mailProvider(), adminEmailEnv: process.env.ADMIN_EMAIL || '' }));
app.post('/api/admin/settings', adminOnly, async (req, res) => {
  const cur = adminSettings();
  const b = req.body || {};
  const s = {
    durationMin: num(b.durationMin, 0, 1440), warnMin: num(b.warnMin, 1, 120),
    notifyEmail: minutes.EMAIL_RE.test(String(b.notifyEmail || '').trim()) ? String(b.notifyEmail).trim() : '',
    notify: { start: !!b.notify?.start, end: !!b.notify?.end, timeout: !!b.notify?.timeout, kick: !!b.notify?.kick, blocked: !!b.notify?.blocked },
    maxPerRoom: num(b.maxPerRoom, 0, 1000), maxRooms: num(b.maxRooms, 0, 1000),
    invites: b.invites !== false, inviteDailyCap: num(b.inviteDailyCap, 0, 100000),
    blocked: cur.blocked,
    glossary: typeof b.glossary === 'string' ? clip(b.glossary, 8000) : cur.glossary,
  };
  try { await db.set('settings', s); } catch (e) { return res.status(500).json({ error: String(e.message).slice(0, 160) }); }
  res.json({ ...adminSettings(), mail: !!minutes.mailProvider() });
});

// ---------- Chặn & giới hạn ----------
app.get('/api/admin/blocks', adminOnly, (_req, res) => res.json(adminSettings().blocked));
app.post('/api/admin/blocks', adminOnly, async (req, res) => {
  const s = adminSettings();
  const type = ['name', 'ip', 'device'].includes(req.body?.type) ? req.body.type : null;
  const value = clip(req.body?.value, 120).trim();
  if (!type || !value) return res.status(400).json({ error: 'Chọn loại và nhập giá trị cần chặn' });
  if (!s.blocked.some((x) => x.type === type && x.value.toLowerCase() === value.toLowerCase())) {
    s.blocked.unshift({ type, value, note: clip(req.body?.note, 200), ts: Date.now() });
    await db.set('settings', s);
  }
  res.json(adminSettings().blocked);
});
app.post('/api/admin/blocks/remove', adminOnly, async (req, res) => {
  const s = adminSettings();
  const { type, value } = req.body || {};
  s.blocked = s.blocked.filter((x) => !(x.type === type && x.value === value));
  await db.set('settings', s);
  res.json(adminSettings().blocked);
});

// ---------- Thống kê ----------
app.get('/api/admin/stats', adminOnly, (req, res) => {
  const days = num(req.query.days, 1, 120) || 30;
  const stored = db.get('usage', {}) || {};
  const merged = {};
  for (const [d, v] of Object.entries(stored)) merged[d] = { ...v };
  for (const [d, v] of Object.entries(usage)) { merged[d] = { ...(merged[d] || {}) }; for (const [k, n] of Object.entries(v)) merged[d][k] = (merged[d][k] || 0) + n; }
  const keys = Object.keys(merged).sort().slice(-days);
  const series = keys.map((d) => ({ date: d, meetings: merged[d].meetings || 0, minutes: merged[d].minutesDone || 0, mail: merged[d].mail || 0, archived: merged[d].archived || 0 }));
  const sum = series.reduce((a, x) => ({ meetings: a.meetings + x.meetings, minutes: a.minutes + x.minutes, mail: a.mail + x.mail, archived: a.archived + x.archived }), { meetings: 0, minutes: 0, mail: 0, archived: 0 });
  res.json({ series, sum, live: liveMeetings().length });
});

// ---------- Lịch sử cuộc họp (quản trị) ----------
app.get('/admin/history', localOnly, (_req, res) => res.redirect('/admin#/lich-su'));
app.get('/api/admin/history', localOnly, async (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const from = req.query.from ? Date.parse(req.query.from) : null;
  const to = req.query.to ? Date.parse(req.query.to) + 864e5 : null;
  let rows;
  try { rows = await db.archList({ q, from, to }); } catch (e) { return res.status(502).json({ error: String(e.message).slice(0, 200) }); }
  const out = rows.map(({ meta, data: a }) => {
    const hits = [];
    if (q && a) {
      for (const m of a.messages || []) {
        const txt = [m.text, m.file?.name, ...Object.values(m.translations || {})].filter(Boolean).join(' ');
        if (txt.toLowerCase().includes(q)) hits.push({ ts: m.ts, name: m.name, text: clip(m.text || m.file?.name, 200), dm: !!m.dm });
      }
      for (const sp of a.speech || []) if (String(sp.text).toLowerCase().includes(q)) hits.push({ ts: sp.ts, name: sp.name, text: clip(sp.text, 200), voice: true });
    }
    return { ...meta, participants: (meta.participants || []).map((p) => (typeof p === 'string' ? p : p.name)), hits: hits.slice(0, 8), hitCount: hits.length };
  });
  res.json(out);
});
app.post('/api/admin/history/delete', localOnly, async (req, res) => {
  const ids = (Array.isArray(req.body?.ids) ? req.body.ids : []).map(String).filter((x) => /^[\w-]{4,40}$/.test(x)).slice(0, 500);
  if (!ids.length) return res.status(400).json({ error: 'Chưa chọn cuộc họp nào' });
  try { res.json({ ok: true, deleted: await db.archDel(ids) }); } catch (e) { res.status(502).json({ error: String(e.message).slice(0, 200) }); }
});
app.get('/api/admin/history/:id', localOnly, async (req, res) => {
  const a = await readArchive(req.params.id);
  if (!a) return res.status(404).json({ error: 'notfound' });
  res.json({ ...a, messages: (a.messages || []).map((m) => (m.poll || m.quiz ? { ...m, card: makeCards.cardText(m, a.quizLog?.[m.id]) } : m)) });
});
app.get('/api/admin/history/:id/docx', localOnly, async (req, res) => {
  const a = await readArchive(req.params.id);
  if (!a) return res.status(404).end();
  try {
    const lang = LANG_OK(req.query.lang);
    const mn = await minutesFor(a.id, a, a.messages, a.title, lang, false);
    writeArchive(a);
    const buf = await minutes.buildDocx({ minutes: mn, meta: meetingMeta(a, a, a.endedAt), lang });
    res.set('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    res.set('Content-Disposition', `attachment; filename="${docName(a, lang)}"`);
    res.send(buf);
  } catch (e) { res.status(500).json({ error: e.code || String(e.message).slice(0, 200) }); }
});
app.get('/api/admin/history/:id/txt', localOnly, async (req, res) => {
  const a = await readArchive(req.params.id);
  if (!a) return res.status(404).end();
  res.set('Content-Disposition', `attachment; filename="chat-${a.id}.txt"`);
  res.type('text/plain; charset=utf-8').send(minutes.transcriptText(a));
});

// Three.js cho cảnh 3D
app.use('/seg', express.static(path.join(__dirname, 'public', 'seg'), { maxAge: '30d' })); // bộ tách người khỏi nền, chạy trong trình duyệt
app.use('/vendor/three', express.static(path.join(__dirname, 'node_modules', 'three', 'build'), { maxAge: '7d' }));
app.use('/vendor/three-addons', express.static(path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm'), { maxAge: '7d' }));
// ---------- Trang giới thiệu (/) và ứng dụng (/app) ----------
const NATIVE = { en: 'English', vi: 'Tiếng Việt', zh: '中文', ja: '日本語', ko: '한국어', th: 'ไทย', id: 'Bahasa Indonesia', ms: 'Bahasa Melayu', fr: 'Français', de: 'Deutsch', es: 'Español', pt: 'Português', it: 'Italiano', ru: 'Русский', ar: 'العربية', hi: 'हिन्दी', km: 'ខ្មែរ', lo: 'ລາວ' };
const cookieLang = (headers) => (/(?:^|;\s*)pm_lang=([a-z]{2})/.exec(headers.cookie || '') || [])[1];
app.get('/', (req, res) => {
  const ip = clientIp(req.headers, req.socket.remoteAddress);
  // thứ tự: link có ?lang → ngôn ngữ khách đã tự chọn → quốc gia của IP → trình duyệt → tiếng Anh
  const lang = [req.query.lang, cookieLang(req.headers), geo.guess(req.headers, ip, LANG_NAMES).lang, 'en'].find((l) => typeof l === 'string' && LANG_NAMES[l]);
  const dict = uiDict(lang), shown = lang;
  const origin = originOf(req.headers);
  const film = JSON.stringify(Object.fromEntries(Object.entries(dict).filter(([k]) => k.startsWith('film.') || k === 'create.title' || k === 'home.create'))).replace(/</g, '\\u003c');
  const vars = {
    LANG: shown, WANT: lang, DIR: shown === 'ar' ? 'rtl' : 'ltr', ORIGIN: origin, NATIVE: NATIVE[lang],
    ALTERNATES: Object.keys(NATIVE).map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(origin)}/?lang=${l}" />`).join(''),
    LANGS: Object.entries(NATIVE).map(([l, n]) => `<li><a href="/?lang=${l}" hreflang="${l}" lang="${l}" data-lang="${l}"${l === lang ? ' aria-current="true"' : ''}>${n}</a></li>`).join(''),
    FILM: film,
  };
  const html = fs.readFileSync(path.join(__dirname, 'views', 'landing.html'), 'utf8')
    .replace(/\{\{([\w.]+)\}\}/g, (_, k) => (k in vars ? (/^(ALTERNATES|LANGS|FILM)$/.test(k) ? vars[k] : esc(vars[k])) : esc(dict[k] ?? k)));
  res.set({ 'Cache-Control': 'private, no-cache', Vary: 'Accept-Language, Cookie' }).type('html').send(html);
});
app.get('/app', (_req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
app.use(express.static(path.join(__dirname, 'public'), { index: false }));
app.get('/r/:id', (req, res) => {
  if (!ROOM_RE.test(req.params.id)) return res.redirect('/');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// =================== Phiên họp: biên bản AI, email, lưu lịch sử ===================
// Một phiên họp bắt đầu khi người đầu tiên vào phòng trống và kết thúc khi mọi người đã rời
// (chờ MEETING_GRACE để tải lại trang không làm cắt phiên) hoặc khi chủ phòng bấm "Kết thúc cuộc họp".
const MEETING_GRACE = Number(process.env.MEETING_END_GRACE_SEC || 120) * 1000;
const endTimers = new Map();
const mkeyFor = (meetingId, uid) => hmac(`mk:${meetingId}:${uid}`).slice(0, 24);
function meetingJoin(r, u, tz) {
  clearTimeout(endTimers.get(r.id)); endTimers.delete(r.id);
  const fresh = !r.meeting;
  if (fresh) {
    const lim = Number.isFinite(r.limitMin) ? r.limitMin : adminSettings().durationMin;
    r.meeting = { id: `${new Date().toISOString().slice(0, 10)}-${rid(4)}`, startedAt: Date.now(), tz: minutes.validTz(String(tz || '')), participants: {}, speech: [], subscribers: [], minutes: {}, limitMin: lim, endsAt: lim > 0 ? Date.now() + lim * 60e3 : 0 };
  }
  const m = r.meeting;
  if (fresh) { armMeetingClock(r); onMeetingStart(r, m); }
  const p = m.participants[u.uid];
  m.participants[u.uid] = { name: u.name, lang: u.lang, role: u.role === 'host' ? 'host' : (p?.role === 'cohost' ? 'cohost' : u.role), firstTs: p?.firstTs || Date.now() };
  if (u.role === 'host' && tz) m.tz = minutes.validTz(String(tz));
  saveRoom(r);
  return m;
}
function scheduleEnd(r, ms) {
  if (!r.meeting) return;
  clearTimeout(endTimers.get(r.id));
  endTimers.set(r.id, setTimeout(() => { endTimers.delete(r.id); if (!rt(r.id).users.size) endMeeting(r); }, ms));
}
const meetingMeta = (r, m, endedAt = null) => ({ roomId: r.id, title: r.title, startedAt: m.startedAt, endedAt, participants: m.participants, tz: m.tz });
/** Biên bản dự phòng khi chưa có khóa Claude: liệt kê nội dung trao đổi theo thời gian */
function plainMinutes(m, messages, lang) {
  const lines = minutes.timeline(m, messages);
  const f = (ts) => new Date(ts).toLocaleTimeString('en-GB', { timeZone: m.tz, hour: '2-digit', minute: '2-digit' });
  return { ai: false, n: lines.length, at: Date.now(), lang, data: { title: '', summary: '', discussion: lines.length ? [{ topic: '—', points: lines.map((l) => `[${f(l.ts)}] ${l.name}: ${l.text}`) }] : [], decisions: [], tasks: [], open_issues: [], next_steps: '' } };
}
const genJobs = new Map();
/** Biên bản theo ngôn ngữ, dùng lại bản đã tạo nếu nội dung chưa đổi */
async function minutesFor(key, m, messages, title, lang, force) {
  m.minutes ||= {};
  const n = minutes.timeline(m, messages).length;
  const cached = m.minutes[lang];
  if (cached && cached.n === n && cached.ai !== false) return cached;
  if (!minutes.available()) return plainMinutes(m, messages, lang);
  if (!n) throw Object.assign(new Error('empty'), { code: 'empty' });
  if (cached && !force && Date.now() - cached.at < 15e3) return { ...cached, stale: true };
  const jk = `${key}:${lang}`;
  if (!genJobs.has(jk)) {
    genJobs.set(jk, minutes.generate({ session: m, messages, title, lang })
      .then((res) => { m.minutes[lang] = { ...res, ai: true }; bump('minutesDone'); return m.minutes[lang]; })
      // AI lỗi (khóa sai, hết hạn mức...) -> vẫn trả bản liệt kê để không mất biên bản
      .catch((e) => { if (e.code === 'empty') throw e; console.log(`Biên bản AI lỗi: ${String(e.message).slice(0, 160)}`); return { ...plainMinutes(m, messages, lang), aiError: true }; })
      .finally(() => genJobs.delete(jk)));
  }
  return genJobs.get(jk);
}
async function liveMinutes(r, lang, force) {
  const m = r.meeting;
  if (!m) throw Object.assign(new Error('nomeeting'), { code: 'nomeeting' });
  const res = await minutesFor(r.id + m.id, m, r.messages, r.title, lang, force);
  saveRoom(r);
  return { minutes: res, meta: meetingMeta(r, m) };
}
const readArchive = (id) => db.archGet(id).catch((e) => { console.log(`Đọc lịch sử lỗi: ${String(e.message).slice(0, 160)}`); return null; });
const writeArchive = (a) => db.archPut(a).catch((e) => console.log(`Lưu lịch sử lỗi: ${String(e.message).slice(0, 160)}`));
const docName = (a, lang) => `${lang === 'vi' ? 'Bien-ban' : 'Minutes'}-${(a.title || a.roomId).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\w-]+/g, '-').slice(0, 40)}-${a.id.slice(0, 10)}.docx`;
async function mailMinutes(a, to, lang) {
  const mn = await minutesFor(a.id, a, a.messages, a.title, lang, true);
  writeArchive(a);
  const meta = meetingMeta(a, a, a.endedAt);
  const L = await minutes.labelsFor(lang);
  const docx = await minutes.buildDocx({ minutes: mn, meta, lang });
  await minutes.sendMail({ to, subject: minutes.fill(L.mailSubject, { title: a.title || a.roomId }), html: await minutes.toHtml({ minutes: mn, meta, lang }), attachments: [{ filename: docName(a, lang), content: docx }] });
}
/** Kết thúc phiên: lưu toàn bộ chat vào lịch sử admin, lập biên bản, gửi email cho người đã đăng ký */
function endMeeting(r) {
  clearTimeout(endTimers.get(r.id)); endTimers.delete(r.id);
  const m = r.meeting;
  if (!m) return;
  const dids = roomDids(r);
  r.meeting = null; saveRoom(r);
  for (const u of [...rt(r.id).users.values()]) if (u.away) removeAway(r, u);
  rt(r.id).pings?.clear();
  for (const d of dids) pushMine(d);
  const messages = r.messages.filter((x) => x.ts >= m.startedAt);
  const a = { ...m, roomId: r.id, title: r.title, endedAt: Date.now(), messages, quizLog: cards.logOf(r, messages), minutes: m.minutes || {} };
  if (!messages.some((x) => x.type !== 'system') && !m.speech.length) {
    for (const s of m.subscribers) console.log(`Phiên ${m.id} không có nội dung -> không gửi biên bản cho ${s.email.replace(/^(.).*@/, '$1***@')}`);
    return;
  }
  writeArchive(a); bump('archived'); clearClock(r.id);
  console.log(`Đã lưu lịch sử phiên họp ${a.id} (${messages.length} tin, ${m.speech.length} câu nói)`);
  (async () => {
    for (const s of a.subscribers) {
      try { await mailMinutes(a, s.email, s.lang); s.sent = Date.now(); }
      catch (e) { s.error = String(e.message).slice(0, 200); console.log(`Gửi biên bản lỗi: ${s.error}`); }
    }
    const admin = notifyTo();
    if (admin && adminSettings().notify.end && minutes.mailProvider()) {
      try {
        const lang = process.env.ADMIN_LANG || 'vi';
        const mn = await minutesFor(a.id, a, a.messages, a.title, lang, false);
        const meta = meetingMeta(a, a, a.endedAt);
        await minutes.sendMail({
          to: admin, subject: `[PolyMeet lưu trữ] ${a.title || a.roomId} · ${new Date(a.startedAt).toLocaleString('vi-VN', { timeZone: a.tz })}`,
          html: await minutes.toHtml({ minutes: mn, meta, lang }),
          attachments: [
            { filename: docName(a, lang), content: await minutes.buildDocx({ minutes: mn, meta, lang }) },
            { filename: `chat-${a.id}.txt`, content: Buffer.from(minutes.transcriptText(a), 'utf8') },
            { filename: `chat-${a.id}.json`, content: Buffer.from(JSON.stringify(a), 'utf8') },
          ],
        });
        a.adminMailed = Date.now(); bump('mail');
      } catch (e) { console.log(`Gửi lưu trữ cho admin lỗi: ${String(e.message).slice(0, 200)}`); }
    }
    writeArchive(a);
  })();
}

// ---- Đồng hồ cuộc họp: cảnh báo sắp hết giờ, tự kết thúc nếu không gia hạn ----
const clockTimers = new Map(); // roomId -> [timeout...]
function clearClock(id) { for (const t of clockTimers.get(id) || []) clearTimeout(t); clockTimers.delete(id); }
function armMeetingClock(r) {
  clearClock(r.id);
  const m = r.meeting; if (!m || !m.endsAt) return;
  const warnMs = Math.max(1, adminSettings().warnMin) * 60e3;
  const now = Date.now(), timers = [];
  const at = (when, fn) => { if (when > now) timers.push(setTimeout(fn, when - now)); };
  const emitClock = (leftSec, final) => io.to(r.id).emit('meeting-clock', { endsAt: m.endsAt, leftSec, warn: true, final: !!final });
  at(m.endsAt - warnMs, () => emitClock(Math.round((m.endsAt - Date.now()) / 1000)));
  at(m.endsAt - 60e3, () => emitClock(60));
  at(m.endsAt, () => {
    if (!r.meeting || r.meeting.id !== m.id) return;
    if (adminSettings().notify.timeout) notifyMeetingEvent('timeout', r, m);
    io.to(r.id).emit('meeting-ended', { by: 'PolyMeet', reason: 'timeout' });
    endMeeting(r);
    setTimeout(() => { for (const u of [...rt(r.id).users.values()]) io.sockets.sockets.get(u.id)?.disconnect(true); }, 1500);
  });
  clockTimers.set(r.id, timers);
}
/** Gia hạn thêm `addMin` phút cho cuộc họp (chủ phòng hoặc quản trị). */
function extendMeeting(r, addMin) {
  const m = r.meeting; if (!m) return 0;
  const base = m.endsAt && m.endsAt > Date.now() ? m.endsAt : Date.now();
  m.endsAt = base + Math.max(1, Math.min(600, addMin)) * 60e3;
  m.limitMin = Math.round((m.endsAt - m.startedAt) / 60e3);
  saveRoom(r); armMeetingClock(r);
  io.to(r.id).emit('meeting-clock', { endsAt: m.endsAt, extended: addMin });
  return m.endsAt;
}

// ---- Thông báo quản trị khi cuộc họp bắt đầu / sự kiện ----
function meetingLink(r) { return `${PUBLIC_ORIGIN || `http://localhost:${PORT}`}/r/${r.id}`; }
function onMeetingStart(r, m) {
  bump('meetings');
  if (!adminSettings().notify.start) return;
  const when = new Date(m.startedAt).toLocaleString('vi-VN', { timeZone: m.tz || 'Asia/Ho_Chi_Minh' });
  const lim = m.limitMin > 0 ? `${m.limitMin} phút` : 'không giới hạn';
  notifyAdmin('start', `Cuộc họp mới: ${r.title || r.id}`,
    `<h3>Có cuộc họp vừa bắt đầu</h3><table cellpadding="6" style="border-collapse:collapse">
     <tr><td><b>Phòng</b></td><td>${esc(r.title || '(chưa đặt tên)')} — <code>${esc(r.id)}</code></td></tr>
     <tr><td><b>Bắt đầu</b></td><td>${esc(when)}</td></tr>
     <tr><td><b>Giới hạn</b></td><td>${esc(lim)}</td></tr>
     <tr><td><b>Mở phòng</b></td><td><a href="${esc(meetingLink(r))}">${esc(meetingLink(r))}</a></td></tr>
     </table><p style="color:#888;font-size:12px">Tắt thông báo này trong /admin → Thông báo.</p>`);
}
function notifyMeetingEvent(kind, r, m, extra = '') {
  const label = { timeout: 'Hết giờ cuộc họp', kick: 'Mời rời khỏi phòng', blocked: 'Chặn người tham gia' }[kind] || kind;
  notifyAdmin(kind, `${label}: ${r.title || r.id}`,
    `<h3>${esc(label)}</h3><p>Phòng <b>${esc(r.title || r.id)}</b> (<code>${esc(r.id)}</code>).</p>${extra}`);
}

// ---- Dữ liệu các cuộc họp đang diễn ra (bảng điều khiển) ----
function liveMeetings() {
  const out = [];
  for (const r of rooms.values()) {
    const m = r.meeting; if (!m) continue;
    const R = rt(r.id);
    const users = activeUsers(R);
    out.push({
      id: r.id, title: r.title || '', startedAt: m.startedAt, endsAt: m.endsAt || 0, limitMin: m.limitMin || 0,
      count: users.length, inCall: users.filter((u) => u.inCall).length, waiting: R.waiting.size,
      locked: !!r.settings.locked, lobby: !!r.settings.lobby,
      people: users.map((u) => ({ name: u.name, lang: u.lang, role: u.role, mic: !!u.mic, cam: !!u.cam, screen: !!u.screen, inCall: !!u.inCall, hand: !!u.hand })),
      messages: r.messages.filter((x) => x.ts >= m.startedAt && x.type !== 'system').length,
      observers: R.observers.size,
    });
  }
  return out.sort((a, b) => a.startedAt - b.startedAt);
}

// =================== Realtime ===================
const isMod = (u) => u && (u.role === 'host' || u.role === 'cohost');
const publicRoom = (r) => ({ title: r.title, info: r.info || null, settings: r.settings, pins: r.pins, spotlight: r.spotlight || null });
const strip = (u) => { const { token, did, ip, visible, awaySince, ...rest } = u; void token; void did; void ip; void visible; void awaySince; return rest; };
const cards = makeCards({ io, rt, rooms, clip, saveRoom, detectLang, translateList, ctxFor, LANG_NAMES });
const DID_RE = /^[a-f0-9]{24}$/;
const REJOIN_GRACE = 12 * 3600e3; // mất kết nối (chuyển ứng dụng, khóa màn hình, rớt mạng): vào lại ngay; chỉ bấm Rời phòng mới phải được duyệt lại
const ANN_TOOLS = new Set(['pen', 'hl', 'line', 'arrow', 'rect', 'ellipse', 'text', 'pin', 'area', 'fix']);
const annFilling = new Set(); // bản dịch bù đang chạy
// ---------- Sửa chung file Word / Excel ----------
const docedit = require('./docedit');
const { parse: parseHtml } = require('node-html-parser');
const DOCS_DIR = path.join(DATA_DIR, 'docs');
fs.mkdirSync(DOCS_DIR, { recursive: true });
const docs = new Map(); // `${roomId}:${msgId}` -> { state, loading, timer }
const docFile = (key) => path.join(DOCS_DIR, `${key.replace(/[^\w-]/g, '_')}.json`);
function docSaveLater(key) {
  const d = docs.get(key); if (!d) return;
  clearTimeout(d.timer);
  d.timer = setTimeout(() => { try { fs.writeFileSync(docFile(key), JSON.stringify(d.state)); } catch {} }, 1500);
}
async function docGet(key, m) {
  let d = docs.get(key);
  if (d?.state) return d.state;
  if (d?.loading) return d.loading;
  d = { state: null }; docs.set(key, d);
  d.loading = (async () => {
    try {
      if (fs.existsSync(docFile(key))) {
        const saved = JSON.parse(fs.readFileSync(docFile(key), 'utf8'));
        // bản lưu từ trước khi có kết quả tính sẵn / tên vùng: nếu chưa ai sửa thì đọc lại file gốc
        const untouched = saved.kind === 'sheet' && !saved.names && saved.sheets.every((x) => !Object.keys(x.dirty || {}).length);
        if (!untouched) { d.state = saved; return d.state; }
      }
    } catch {}
    const src = path.join(UPLOAD_DIR, path.basename(m.file.url));
    if (!fs.existsSync(src)) throw Object.assign(new Error('gone'), { code: 'gone' });
    d.state = await docedit.load(src, m.file);
    return d.state;
  })();
  try { return await d.loading; } catch (e) { docs.delete(key); throw e; } finally { d.loading = null; }
}
// chỉ giữ thẻ và thuộc tính an toàn trong đoạn văn Word gửi lên
const DOC_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'table', 'thead', 'tbody', 'tr', 'td', 'th', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'sup', 'sub', 'a', 'br', 'span', 'blockquote', 'hr', 'div', 'font']);
function cleanHtml(html) {
  const root = parseHtml(`<div>${String(html).slice(0, 200000)}</div>`);
  const walk = (n) => {
    for (const c of [...n.childNodes]) {
      if (c.nodeType === 8) { c.remove(); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.rawTagName?.toLowerCase();
      if (!DOC_TAGS.has(tag)) { if (/^(script|style|iframe|object|embed|svg|math|img|video|audio|form|input|button|textarea|select|link|meta)$/.test(tag)) c.remove(); else { walk(c); c.replaceWith(...c.childNodes); } continue; }
      const keep = {};
      const st = (c.getAttribute('style') || '').split(';').map((x) => x.trim()).filter((x) => /^(text-align|font-weight|font-style|text-decoration|color)\s*:\s*[#\w\s-]+$/i.test(x)).join(';');
      if (st) keep.style = st;
      const href = c.getAttribute('href'); if (tag === 'a' && href && /^https?:\/\//i.test(href)) keep.href = href;
      const cs = c.getAttribute('colspan'); if (cs && /^\d{1,2}$/.test(cs)) keep.colspan = cs;
      for (const a of Object.keys(c.attributes)) c.removeAttribute(a);
      for (const [a, v] of Object.entries(keep)) c.setAttribute(a, v);
      walk(c);
    }
  };
  walk(root.firstChild);
  return root.firstChild.innerHTML;
}
const askBudget = new Map(); // phòng:uid -> số câu hỏi AI trong ngày
const reviewing = new Set(); // tài liệu đang được AI rà
const ANN_NOTES = new Set(['pin', 'area', 'fix']); // bình luận có số thứ tự, trả lời, trạng thái
const isAnnFile = (f) => !!f && (/^image\//.test(f.mime || '') || /pdf/.test(f.mime || '') || /\.pdf$/i.test(f.name || ''));

// thiết bị đang mở PolyMeet (để mời sang cuộc họp khác ngay cả khi đang ở phòng khác)
const devices = new Map(); // did -> { name, sockets:Set }
const online = (did) => !!devices.get(did)?.sockets.size;

// ---------- Giữ chỗ khi tạm mất kết nối ----------
// Chuyển sang ứng dụng khác / khóa màn hình iPad làm trình duyệt ngắt kết nối. Người đó vẫn ở trong cuộc họp
// với trạng thái "tạm vắng"; quá AWAY_GRACE mà không quay lại thì mới tính là đã rời.
const AWAY_GRACE = Number(process.env.AWAY_GRACE_SEC || 600) * 1000;
const AWAY_ALONE_MAX = 2 * 3600e3; // phòng không còn ai khác: giữ tối đa 2 giờ cho người đang họp ở phòng khác
const awayTimers = new Map(); // socket id cũ -> timeout
const activeUsers = (R) => [...R.users.values()].filter((u) => !u.away);
const roomDids = (r) => new Set([...rt(r.id).users.values()].map((u) => u.did).filter(Boolean));
function systemMsg(r, kind, who) {
  const m = { id: rid(), type: 'system', kind, name: who, ts: Date.now() };
  r.messages.push(m);
  if (r.messages.length > 1000) r.messages.shift();
  saveRoom(r);
  io.to(r.id).emit('chat', m);
}
function removeAway(r, u, announce) {
  clearTimeout(awayTimers.get(u.id)); awayTimers.delete(u.id);
  const R = rt(r.id);
  if (R.users.get(u.id) !== u) return;
  R.users.delete(u.id);
  io.to(r.id).emit('user-left', { id: u.id });
  if (announce) {
    systemMsg(r, 'leave', u.name);
    if (u.did) R.pings?.delete(u.did);
    if (!R.users.size) scheduleEnd(r, 20e3);
  }
  touchRoom(r); if (u.did) pushMine(u.did);
}
const inOtherRoom = (did, roomId) => [...runtime].some(([id, R]) => id !== roomId && [...R.users.values()].some((u) => u.did === did && !u.away));
function armAway(r, u) {
  clearTimeout(awayTimers.get(u.id));
  awayTimers.set(u.id, setTimeout(() => {
    awayTimers.delete(u.id);
    if (rooms.get(r.id) !== r || rt(r.id).users.get(u.id) !== u) return;
    // đang ở cuộc họp khác: vẫn tính là tham gia cuộc họp này
    const keep = u.did && r.meeting && inOtherRoom(u.did, r.id) && (activeUsers(rt(r.id)).length || Date.now() - u.awaySince < AWAY_ALONE_MAX);
    if (keep) armAway(r, u); else removeAway(r, u, true);
  }, AWAY_GRACE));
}

// ---------- Các cuộc họp tôi đang tham gia + báo khi được nhắc tên ----------
function myRooms(did) {
  const out = [];
  for (const r of rooms.values()) {
    const R = runtime.get(r.id); if (!R || !r.meeting) continue;
    const mine = [...R.users.values()].filter((u) => u.did === did); if (!mine.length) continue;
    const p = R.pings?.get(did);
    out.push({ id: r.id, title: r.title || '', host: mine.some((u) => u.role === 'host'), live: mine.some((u) => !u.away),
      count: new Set(activeUsers(R).map((u) => u.uid)).size, startedAt: r.meeting.startedAt, n: p?.n || 0, by: p?.by || '', kind: p?.kind || '' });
  }
  return out.sort((a, b) => a.startedAt - b.startedAt);
}
const mineTimers = new Map();
function pushMine(did) {
  if (!did || mineTimers.has(did) || !online(did)) return;
  mineTimers.set(did, setTimeout(() => {
    mineTimers.delete(did);
    const d = devices.get(did); if (!d) return;
    const list = myRooms(did);
    for (const sid of d.sockets) io.to(sid).emit('my-rooms', list);
  }, 120));
}
const touchRoom = (r) => { for (const d of roomDids(r)) pushMine(d); };
/** Có gọi đúng tên không: tên một chữ ngắn (An, Lan…) dễ trùng chữ thường nên chỉ tính khi có @ */
function namesIn(text, name) {
  const s = String(text || ''), n = String(name || '').trim();
  if (!s || n.length < 2) return false;
  if (s.toLowerCase().includes(`@${n.toLowerCase()}`)) return true;
  const multi = /\s/.test(n);
  if (!multi && n.length < 4) return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, multi ? 'iu' : 'u').test(s);
}
function notifyMention(r, from, { text = '', mentions = [], dm = null }) {
  const R = rt(r.id), seen = new Set();
  for (const u of R.users.values()) {
    if (!u.did || u.uid === from.uid || u.did === from.did || seen.has(u.did)) continue;
    const kind = dm ? (dm.includes(u.uid) ? 'dm' : null) : mentions.includes(u.uid) || mentions.includes('*') || namesIn(text, u.name) ? 'name' : null;
    if (!kind) continue;
    seen.add(u.did);
    // đang nhìn vào phòng này rồi thì không cần báo
    if ([...R.users.values()].some((x) => x.did === u.did && !x.away && x.visible)) continue;
    const pings = (R.pings ||= new Map());
    pings.set(u.did, { n: (pings.get(u.did)?.n || 0) + 1, by: from.name, kind });
    pushMine(u.did);
  }
}

function targetLangs(roomId, exclude, onlyUids) {
  const set = new Set();
  for (const u of rt(roomId).users.values()) {
    if (onlyUids && !onlyUids.includes(u.uid)) continue;
    if (u.lang !== exclude) set.add(u.lang);
  }
  return [...set];
}
function emitLobby(roomId) {
  const list = [...rt(roomId).waiting.values()].map(({ id, name, lang, ts, rejoin }) => ({ id, name, lang, ts, rejoin }));
  for (const u of rt(roomId).users.values()) if (isMod(u)) io.to(u.id).emit('lobby', list);
}
/** Gửi sự kiện của 1 tin nhắn: tin nhóm -> cả phòng; tin riêng -> chỉ 2 người trong cuộc */
function emitFor(roomId, m, ev, payload) {
  if (!m.dm) return io.to(roomId).emit(ev, payload);
  for (const u of rt(roomId).users.values()) if (m.dm.includes(u.uid)) io.to(u.id).emit(ev, payload);
}
const canSee = (m, u) => !m.dm || m.dm.includes(u.uid);
const num = (v, lo, hi) => { const n = Number(v); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : lo; };

// ---- Quyền điều phối dùng chung cho chủ phòng/đồng chủ phòng (qua socket) và quản trị viên (qua trang quản trị) ----
// actor = { id: socketId|null, name, role: 'host'|'cohost', admin?: true }
const lobbyList = (R) => [...R.waiting.values()].map(({ id, name, lang, ts, rejoin }) => ({ id, name, lang, ts, rejoin }));
function modAction(r, actor, action, target, value) {
  const R = rt(r.id), roomId = r.id;
  const tu = R.users.get(target);
  const isHostActor = actor.role === 'host';
  const force = (id, patch) => io.to(id).emit('force', { ...patch, by: actor.name });
  const finish = (id, ev) => { io.to(id).emit(ev, { by: actor.name }); setTimeout(() => io.sockets.sockets.get(id)?.disconnect(true), 400); };
  const protectedFrom = (u) => !u || (!actor.admin && (u.role === 'host' || (u.role === 'cohost' && !isHostActor)));
  const setLock = (u, lock) => { u.micLocked = lock; if (lock) R.hostMuted.add(u.uid); else R.hostMuted.delete(u.uid); };
  switch (action) {
    case 'admit': case 'deny': {
      const ids = target === '*' ? [...R.waiting.keys()] : [target];
      let n = 0;
      for (const wid of ids) {
        const w = R.waiting.get(wid); if (!w) continue;
        R.waiting.delete(wid); n++;
        if (action === 'admit') {
          const t = w.token && r.admitted[w.token] ? w.token : rid(12);
          r.admitted[t] = { role: 'guest', ...r.admitted[t], name: w.name, did: w.did, left: false, leftAt: null };
          saveRoom(r);
          io.to(wid).emit('admitted', { token: t });
        } else finish(wid, 'denied');
      }
      emitLobby(roomId);
      return n > 0;
    }
    case 'kick':
      if (protectedFrom(tu) || tu.id === actor.id) return false;
      if (tu.token) { r.banned.push(tu.token); delete r.admitted[tu.token]; saveRoom(r); }
      if (tu.away) removeAway(r, tu); else finish(tu.id, 'kicked');
      io.to(roomId).emit('note', { kind: 'kicked', name: tu.name, by: actor.name });
      if (adminSettings().notify.kick) notifyMeetingEvent('kick', r, r.meeting || { startedAt: Date.now() }, `<p><b>${esc(tu.name)}</b> bị <b>${esc(actor.name)}</b> mời rời khỏi phòng.</p>`);
      return true;
    case 'mute': { // value = true: khoá mic, người đó không tự bật lại được
      if (!tu || (protectedFrom(tu) && tu.id !== actor.id)) return false;
      const lock = !!value || !r.settings.allowUnmute;
      if (lock) setLock(tu, true);
      tu.mic = false; force(tu.id, { mic: false, locked: lock });
      io.to(roomId).emit('user-updated', strip(tu));
      return true;
    }
    case 'unlockMic': if (!tu) return false; setLock(tu, false); force(tu.id, { micUnlocked: true }); io.to(roomId).emit('user-updated', strip(tu)); return true;
    case 'askUnmute': if (!tu || !tu.inCall || tu.mic) return false; setLock(tu, false); force(tu.id, { askUnmute: true }); io.to(roomId).emit('user-updated', strip(tu)); return true;
    case 'stopCam': if (!tu) return false; force(tu.id, { cam: false }); return true;
    case 'stopScreen': if (!tu) return false; force(tu.id, { screen: false }); return true;
    case 'lowerHand': if (!tu) return false; force(tu.id, { hand: false }); return true;
    // Trao lời: tắt và khoá mic mọi người, trừ chủ phòng, đồng chủ phòng, người được nói xuyên suốt và người được mời
    case 'giveFloor': {
      if (!tu || !tu.inCall) return false;
      for (const u of R.users.values()) if (u.floor) { u.floor = false; io.to(roomId).emit('user-updated', strip(u)); }
      R.floor = tu.uid;
      Object.assign(tu, { floor: true, hand: false, handAt: 0 });
      if (R.floorLocked.has(tu.uid) || tu.micLocked) { R.floorLocked.delete(tu.uid); setLock(tu, false); }
      for (const u of R.users.values()) {
        if (u.id === tu.id || u.id === actor.id || isMod(u) || u.speaker || !u.inCall) continue;
        if (!u.micLocked) R.floorLocked.add(u.uid);
        setLock(u, true); u.mic = false;
        force(u.id, { mic: false, locked: true, floor: tu.name });
        io.to(roomId).emit('user-updated', strip(u));
      }
      io.to(roomId).emit('user-updated', strip(tu));
      force(tu.id, { hand: false, floorYou: true });
      io.to(roomId).emit('floor', { name: tu.name, id: tu.id, by: actor.name });
      return true;
    }
    case 'endFloor': {
      let name = '';
      for (const u of R.users.values()) if (u.floor) { name = u.name; u.floor = false; io.to(roomId).emit('user-updated', strip(u)); }
      R.floor = null;
      for (const u of R.users.values()) if (R.floorLocked.has(u.uid) && u.micLocked) { setLock(u, false); force(u.id, { micUnlocked: true, quiet: true }); io.to(roomId).emit('user-updated', strip(u)); }
      R.floorLocked.clear();
      io.to(roomId).emit('floor', { name: null, ended: name, by: actor.name });
      return true;
    }
    case 'speaker': { // cho phép / bỏ quyền nói xuyên suốt (không bị tắt mic khi trao lời)
      if (!tu) return false;
      tu.speaker = !!value;
      if (tu.speaker) { R.speakers.add(tu.uid); if (R.floorLocked.has(tu.uid)) { R.floorLocked.delete(tu.uid); setLock(tu, false); force(tu.id, { micUnlocked: true }); } }
      else R.speakers.delete(tu.uid);
      force(tu.id, { speaker: tu.speaker });
      io.to(roomId).emit('user-updated', strip(tu));
      return true;
    }
    case 'lowerAll': for (const u of R.users.values()) if (u.hand) force(u.id, { hand: false }); return true;
    case 'removeFromCall': if (!tu || protectedFrom(tu) || !tu.inCall) return false; force(tu.id, { leaveCall: true }); return true;
    case 'muteAll':
      for (const u of R.users.values()) {
        if (u.id === actor.id || (!actor.admin && isMod(u)) || u.role === 'host' || !u.inCall) continue;
        const lock = !!value || !r.settings.allowUnmute;
        if (lock) setLock(u, true);
        u.mic = false; io.to(roomId).emit('user-updated', strip(u));
        force(u.id, { mic: false, locked: lock });
      }
      return true;
    case 'spotlight': // ghim người nói cho mọi người
      r.spotlight = tu ? tu.uid : null; saveRoom(r);
      io.to(roomId).emit('room', { ...publicRoom(r), by: actor.name, changed: ['spotlight'] });
      return true;
    case 'cohost':
      if (!tu || tu.role === 'host' || !isHostActor) return false;
      tu.role = value ? 'cohost' : 'guest';
      if (tu.token && r.admitted[tu.token]) { r.admitted[tu.token].role = tu.role; saveRoom(r); }
      io.to(roomId).emit('user-updated', strip(tu));
      if (value) io.to(tu.id).emit('lobby', lobbyList(R));
      return true;
    case 'endMeeting': // kết thúc phiên họp cho mọi người -> mọi người được hỏi có muốn nhận biên bản qua email
      if (!isHostActor) return false;
      io.to(roomId).emit('meeting-ended', { by: actor.name });
      endMeeting(r);
      setTimeout(() => { for (const u of [...R.users.values()]) io.sockets.sockets.get(u.id)?.disconnect(true); }, 1500);
      return true;
    case 'endCall':
      for (const u of R.users.values()) if (u.inCall) force(u.id, { leaveCall: true });
      return true;
    case 'extend': // gia hạn thời lượng họp
      if (!r.meeting) return false;
      extendMeeting(r, num(value, 1, 600) || 15);
      return true;
    case 'setLimit': {
      if (!isHostActor || !r.meeting) return false;
      const min = num(value, 0, 600);
      r.limitMin = min; r.meeting.limitMin = min; r.meeting.endsAt = min > 0 ? r.meeting.startedAt + min * 60e3 : 0;
      saveRoom(r); armMeetingClock(r); io.to(roomId).emit('meeting-clock', { endsAt: r.meeting.endsAt });
      return true;
    }
    default: return false;
  }
}
const ROOM_FLAGS = ['lobby', 'locked', 'allowUnmute', 'allowShare', 'allowChat', 'allowPrivate', 'allowAnnotate'];
function applyRoomSettings(r, by, patch = {}) {
  const s = r.settings, R = rt(r.id), roomId = r.id;
  for (const k of ROOM_FLAGS) if (k in patch) s[k] = !!patch[k];
  if ('context' in patch) s.context = clip(patch.context, 3000);
  if ('title' in patch) r.title = clip(patch.title, 60).trim() || r.title; // đã đặt tên thì không để trống
  if (patch.info) r.info = cleanInfo(patch.info);
  if ('allowUnmute' in patch && s.allowUnmute) {
    for (const u of R.users.values()) if (u.micLocked) { u.micLocked = false; io.to(u.id).emit('force', { micUnlocked: true, by }); io.to(roomId).emit('user-updated', strip(u)); }
    R.hostMuted.clear();
  }
  if (!s.lobby) {
    for (const [wid, w] of [...R.waiting]) {
      R.waiting.delete(wid);
      const t = rid(12); r.admitted[t] = { name: w.name, role: 'guest', did: w.did };
      io.to(wid).emit('admitted', { token: t });
    }
  }
  if (!s.allowShare) for (const u of R.users.values()) if (u.screen && !isMod(u)) io.to(u.id).emit('force', { screen: false, by });
  saveRoom(r);
  emitLobby(roomId);
  io.to(roomId).emit('room', { ...publicRoom(r), by, changed: Object.keys(patch) });
  if ('title' in patch) touchRoom(r);
}

io.on('connection', (socket) => {
  let roomId = null, me = null, room = null, waitingIn = null;
  const itr = new Map(); // dịch câu dở: lang -> { busy, next }
  const annOpen = new Set();
  let inviteBudget = { n: 0, t: Date.now() };

  socket.on('hello', ({ did, name } = {}) => {
    if (!DID_RE.test(String(did)) || socket.data.did) return;
    socket.data.did = did;
    const d = devices.get(did) || { name: '', sockets: new Set() };
    d.sockets.add(socket.id); if (name) d.name = clip(name, 40);
    devices.set(did, d);
    socket.emit('my-rooms', myRooms(did));
  });
  // tab này đang được nhìn hay đang ẩn phía sau
  socket.on('vis', ({ on } = {}) => {
    if (!me) return;
    me.visible = !!on;
    if (me.visible && me.did && rt(roomId).pings?.delete(me.did)) pushMine(me.did);
  });
  // rời hẳn một cuộc họp khác mà mình không còn mở
  socket.on('leave-other', ({ room: id } = {}) => {
    const did = socket.data.did, r = did && rooms.get(String(id)); if (!r) return;
    for (const u of [...rt(r.id).users.values()]) {
      if (u.did !== did || !u.away) continue;
      if (u.token && r.admitted[u.token]) r.admitted[u.token].left = true;
      removeAway(r, u, true);
    }
    saveRoom(r);
  });

  // ---- Theo dõi ngầm (quản trị): chỉ đọc chat/phụ đề/danh sách, không hiện với người trong phòng ----
  let observing = null;
  const canObserve = () => adminCookieOk(socket.handshake.headers) || ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.handshake.address || '');
  socket.on('admin-observe', ({ room: id } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!canObserve()) return ack({ error: 'forbidden' });
    const r = rooms.get(String(id));
    if (!r) return ack({ error: 'notfound' });
    const R = rt(r.id);
    if (observing && observing !== r.id) { socket.leave(observing); rt(observing).observers.delete(socket.id); }
    observing = r.id;
    R.observers.add(socket.id);
    socket.join(r.id); // nhận mọi sự kiện io.to(room) nhưng KHÔNG nằm trong R.users -> vô hình với người khác
    const m = r.meeting;
    ack({
      ok: true, room: publicRoom(r),
      users: [...R.users.values()].map(strip),
      waiting: [...R.waiting.values()].map(({ id: wid, name, lang, ts }) => ({ id: wid, name, lang, ts })),
      messages: r.messages.filter((x) => !x.dm).slice(-300),
      meeting: m ? { id: m.id, startedAt: m.startedAt, endsAt: m.endsAt || 0, limitMin: m.limitMin || 0 } : null,
    });
  });
  socket.on('admin-observe-stop', () => { if (observing) { socket.leave(observing); rt(observing).observers.delete(socket.id); observing = null; } });

  let joining = false;
  socket.on('join', async ({ room: id, name, lang, hostKey, guestToken, voice, tz, prev, vis } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (me || joining) return ack({ error: 'already' });
    joining = true;
    let r; try { r = await loadRoom(id); } finally { joining = false; }
    if (!socket.connected) return;
    if (!r) return ack({ error: 'notfound' });
    const R = rt(id);
    name = clip(name, 40).trim() || 'Guest';
    lang = validLang(lang);
    const did = socket.data.did || null;
    if (did) { const d = devices.get(did); if (d) d.name = name; }
    // Chặn theo tên / thiết bị / IP (quản trị)
    const ipAddr = clientIp(socket.handshake.headers, socket.handshake.address);
    const isHost0 = hostKey && sha(hostKey) === r.hostKeyHash;
    if (!isHost0) {
      const bl = adminSettings().blocked;
      const hit = bl.find((x) => (x.type === 'name' && x.value.toLowerCase() === name.toLowerCase()) || (x.type === 'device' && did && x.value === did) || (x.type === 'ip' && ipAddr && x.value === ipAddr));
      if (hit) {
        if (adminSettings().notify.blocked) notifyAdmin('blocked', `Chặn người vào phòng ${r.title || r.id}`, `<p>Một người bị chặn đã cố vào phòng <b>${esc(r.title || r.id)}</b> (<code>${esc(r.id)}</code>).</p><p>Tên: <b>${esc(name)}</b> · Quy tắc chặn: ${esc(hit.type)} = <code>${esc(hit.value)}</code></p>`);
        return ack({ error: 'banned' });
      }
      // Giới hạn số người mỗi phòng
      const cap = adminSettings().maxPerRoom;
      if (cap > 0 && activeUsers(R).length >= cap && ![...R.users.values()].some((u) => u.away && u.token && u.token === guestToken)) return ack({ error: 'full' });
    }

    let role = null, token = null, rejoin = false;
    if (hostKey && sha(hostKey) === r.hostKeyHash) role = 'host';
    else if (guestToken && r.banned.includes(guestToken)) return ack({ error: 'banned' });
    else if (guestToken && r.admitted[guestToken]) {
      const a = r.admitted[guestToken];
      const live = [...R.users.values()].some((u) => u.token === guestToken);
      if (!live && (a.left || (a.leftAt && Date.now() - a.leftAt > REJOIN_GRACE))) rejoin = true;
      else { role = a.role || 'guest'; token = guestToken; }
    }

    if (!role) {
      if (r.settings.locked) return ack({ error: 'locked' });
      if (r.settings.lobby) { // phòng chờ đã tắt thì người vào lại cũng vào thẳng
        leaveWaiting();
        waitingIn = id;
        R.waiting.set(socket.id, { id: socket.id, name, lang, ts: Date.now(), rejoin, token: rejoin ? guestToken : null, did, ip: ipAddr });
        emitLobby(id);
        const modsOnline = activeUsers(R).some(isMod);
        return ack({ waiting: true, rejoin, title: r.title, modsOnline });
      }
      role = 'guest';
    }
    if (role !== 'host' && !token) { token = rid(12); r.admitted[token] = { name, role, did }; }
    if (token) Object.assign(r.admitted[token], { name, did: did || r.admitted[token].did, left: false, leftAt: null });
    if (did) { r.devices ||= {}; r.devices[did] = { name, ts: Date.now() }; }
    saveRoom(r);
    leaveWaiting();

    roomId = id; room = r;
    room.annotations ||= {};
    // uid ổn định qua các lần kết nối lại (để nhận ra tin nhắn cũ của chính mình, giữ nguyên màu)
    const uid = role === 'host' ? 'host' : sha(token).slice(0, 12);
    // quay lại sau khi tạm mất kết nối: nhận lại đúng chỗ cũ, không báo "rời phòng / vào phòng"
    let back = null;
    for (const g of [...R.users.values()]) {
      if (g.uid !== uid || (g.did && did && g.did !== did)) continue;
      if (g.away) { back = g; removeAway(r, g); }
      else if (prev && g.id === prev && g.did === did) { // kết nối cũ đã chết nhưng máy chủ chưa kịp biết
        back = g; R.users.delete(g.id); io.to(id).emit('user-left', { id: g.id });
        io.sockets.sockets.get(g.id)?.disconnect(true);
      }
    }
    const session = rid(16);
    tokens.set(session, { sid: socket.id, roomId: id, uid });
    socket.data.session = session;
    me = {
      id: socket.id, uid, did, name, lang, role, token, voice: voice === 'm' ? 'm' : 'f',
      color: COLORS[parseInt(sha(uid).slice(0, 6), 16) % COLORS.length],
      mic: false, cam: false, hand: false, handAt: 0, screen: false, inCall: false, speaker: R.speakers.has(uid), floor: R.floor === uid,
      // vào giữa lượt phát biểu của người khác: mic cũng bị khoá như mọi người
      micLocked: R.hostMuted.has(uid) || (!!R.floor && R.floor !== uid && role !== 'host' && role !== 'cohost' && !R.speakers.has(uid) && (R.floorLocked.add(uid), R.hostMuted.add(uid), true)), joinedAt: back?.joinedAt || Date.now(), ip: ipAddr, away: false, visible: vis !== false,
    };
    R.users.set(socket.id, me);
    socket.join(roomId);
    const ms = meetingJoin(r, me, tz);
    socket.to(roomId).emit('user-joined', strip(me));
    if (!back) systemMsg(r, 'join', me.name);
    if (me.visible && did) R.pings?.delete(did);
    touchRoom(r);
    const msgs = r.messages.filter((m) => canSee(m, me)).slice(-600);
    const ann = {};
    for (const m of msgs) if (r.annotations[m.id]?.length) ann[m.id] = r.annotations[m.id];
    ack({
      self: strip(me), session, guestToken: token,
      users: [...R.users.values()].map(strip),
      messages: msgs, annotations: ann, quiz: cards.mine(r, uid),
      room: publicRoom(r),
      meeting: { id: ms.id, startedAt: ms.startedAt, endsAt: ms.endsAt || 0, limitMin: ms.limitMin || 0, mkey: mkeyFor(ms.id, uid), minutes: !!minutes.available(), mail: !!minutes.mailProvider(), zalo: zalo.available('task') },
      tasks: r.tasks || [],
      // vào trễ: cuộc họp đã bắt đầu hơn 2 phút và đã có trao đổi -> gợi ý tóm tắt
      late: !back && minutes.available() && me.joinedAt - ms.startedAt > 120e3 && minutes.timeline(ms, r.messages).filter((l) => l.ts < me.joinedAt).length >= 3 ? Math.round((me.joinedAt - ms.startedAt) / 60e3) : 0,
      lobby: isMod(me) ? [...R.waiting.values()].map(({ id: wid, name: n, lang: l, ts, rejoin: rj }) => ({ id: wid, name: n, lang: l, ts, rejoin: rj })) : [],
    });
  });

  socket.on('cancel-knock', () => leaveWaiting());
  function leaveWaiting() {
    if (!waitingIn) return;
    rt(waitingIn).waiting.delete(socket.id);
    emitLobby(waitingIn);
    waitingIn = null;
  }
  // Bấm "Rời phòng": lần sau vào lại phải được chủ phòng / điều phối viên duyệt
  let leftOnPurpose = false;
  socket.on('leave-room', () => {
    leftOnPurpose = true;
    if (me?.token && room.admitted[me.token]) { room.admitted[me.token].left = true; saveRoom(room); }
  });

  // ---------- Mời sang cuộc họp ----------
  socket.on('contacts', (_x, ack) => {
    if (typeof ack !== 'function' || !me || !me.did) return ack?.([]);
    const here = new Set([...rt(roomId).users.values()].map((u) => u.did));
    const out = new Map();
    for (const r of rooms.values()) {
      if (!r.devices?.[me.did]) continue;
      for (const [did, info] of Object.entries(r.devices)) {
        if (did === me.did || here.has(did) || !online(did) || out.has(did)) continue;
        out.set(did, { did, name: devices.get(did)?.name || info.name });
      }
    }
    ack([...out.values()].slice(0, 50));
  });
  socket.on('invite', ({ did } = {}, ack) => {
    if (!me || !DID_RE.test(String(did)) || !online(did)) return ack?.({ error: 'offline' });
    if (Date.now() - inviteBudget.t > 60e3) inviteBudget = { n: 0, t: Date.now() };
    if (++inviteBudget.n > 20) return ack?.({ error: 'rate' });
    // phải từng chung phòng với người được mời (không mời người lạ)
    const known = [...rooms.values()].some((r) => r.devices?.[me.did] && r.devices?.[did]);
    if (!known) return ack?.({ error: 'unknown' });
    let token = null;
    if (isMod(me)) { // điều phối viên mời -> vào thẳng, không phải chờ duyệt
      token = rid(12);
      room.admitted[token] = { name: devices.get(did)?.name || 'Guest', role: 'guest', did };
      saveRoom(room);
    }
    for (const sid of devices.get(did).sockets) io.to(sid).emit('invited', { room: roomId, title: room.title, by: me.name, token });
    ack?.({ ok: true });
  });

  // ---------- Quyền chủ phòng / điều phối viên ----------
  socket.on('mod', ({ action, target, value } = {}) => { if (isMod(me)) modAction(room, me, action, target, value); });
  socket.on('room-settings', (patch = {}) => { if (isMod(me)) applyRoomSettings(room, me.name, patch); });

  socket.on('update-me', (patch = {}) => {
    if (!me) return;
    const R = rt(roomId);
    if ('lang' in patch) me.lang = validLang(patch.lang);
    if ('voice' in patch) me.voice = patch.voice === 'm' ? 'm' : 'f';
    if ('mic' in patch) me.mic = !!patch.mic && !R.hostMuted.has(me.uid);
    if ('cam' in patch) me.cam = !!patch.cam;
    if ('hand' in patch) { const up = !!patch.hand; if (up && !me.hand) me.handAt = Date.now(); if (!up) me.handAt = 0; me.hand = up; }
    if ('stt' in patch) me.stt = !!patch.stt; // người này có gửi phụ đề (để người nghe biết có hạ giọng gốc hay không)
    if ('inCall' in patch) me.inCall = !!patch.inCall;
    if ('screen' in patch) {
      const want = !!patch.screen && (room.settings.allowShare || isMod(me));
      if (want) for (const u of R.users.values()) if (u.screen && u.id !== me.id) io.to(u.id).emit('force', { screen: false, by: me.name, replaced: true });
      if (me.screen !== want) R.sd = null; // bắt đầu hoặc dừng chia sẻ: xóa nét vẽ cũ
      me.screen = want;
    }
    if (!me.inCall) { Object.assign(me, { mic: false, cam: false, screen: false, hand: false, handAt: 0, sfu: 0 }); R.sfu?.delete(socket.id); }
    io.to(roomId).emit('user-updated', strip(me));
  });

  // ---------- Vẽ lên màn hình đang chia sẻ (chỉ giữ trong lúc chia sẻ, không lưu lại) ----------
  const SD_TOOLS = new Set(['pen', 'arrow', 'rect', 'laser']);
  /** Trạng thái nét vẽ của màn hình đang được chia sẻ trong phòng */
  function sdState() {
    if (!me || !me.inCall) return null;
    const R = rt(roomId), sharer = [...R.users.values()].find((u) => u.screen && u.inCall && !u.away);
    if (!sharer) return null;
    if (R.sd?.of !== sharer.id) R.sd = { of: sharer.id, allow: true, shapes: [] };
    return R.sd;
  }
  const sdCan = (sd) => sd.of === me.id || isMod(me) || (sd.allow && room.settings.allowAnnotate !== false);
  function sdShape(sd, s) {
    if (!s || !SD_TOOLS.has(s.tool) || !Array.isArray(s.pts) || !/^[a-z0-9]{6,16}$/.test(String(s.id))) return null;
    const pts = s.pts.slice(0, 1600).map((v) => num(v, 0, 1)), need = s.tool === 'arrow' || s.tool === 'rect' ? 4 : 2;
    if (pts.length < need || pts.length % 2) return null;
    return { id: s.id, of: sd.of, from: me.id, uid: me.uid, name: me.name, tool: s.tool, color: /^#[0-9a-f]{6}$/i.test(s.color) ? s.color : '#e5281e', pts: need === 4 ? pts.slice(0, 4) : pts };
  }
  socket.on('sd-sync', (ack) => { const sd = sdState(); if (typeof ack === 'function') ack(sd && { of: sd.of, allow: sd.allow, shapes: sd.shapes }); });
  socket.on('sd-live', (s) => {
    const sd = sdState(); if (!sd || !sdCan(sd)) return;
    if (s?.end) return void socket.to(roomId).emit('sd-live', { of: sd.of, from: me.id, end: true });
    const x = sdShape(sd, s); if (x) socket.to(roomId).volatile.emit('sd-live', x);
  });
  socket.on('sd-add', (s, ack) => {
    const sd = sdState(), x = sd && sdCan(sd) && sdShape(sd, s);
    if (!x || sd.shapes.some((y) => y.id === x.id)) return ack?.({ error: 'denied' });
    if (x.tool !== 'laser') { sd.shapes.push(x); if (sd.shapes.length > 300) io.to(roomId).emit('sd-del', { ids: [sd.shapes.shift().id] }); }
    io.to(roomId).emit('sd-add', x); ack?.({ ok: true });
  });
  const sdDrop = (sd, fn) => { const ids = sd.shapes.filter(fn).map((x) => x.id); if (!ids.length) return; sd.shapes = sd.shapes.filter((x) => !ids.includes(x.id)); io.to(roomId).emit('sd-del', { ids }); };
  const sdBoss = (sd) => sd.of === me.id || isMod(me);
  socket.on('sd-del', ({ id } = {}) => { const sd = sdState(); if (sd) sdDrop(sd, (x) => x.id === id && (x.uid === me.uid || sdBoss(sd))); });
  socket.on('sd-clear', () => { const sd = sdState(); if (sd) sdDrop(sd, (x) => x.uid === me.uid || sdBoss(sd)); });
  socket.on('sd-allow', ({ on } = {}) => { const sd = sdState(); if (!sd || sd.of !== me.id) return; sd.allow = !!on; io.to(roomId).emit('sd-allow', { on: sd.allow }); });

  socket.on('ice', async (ack) => {
    if (typeof ack !== 'function') return;
    if (!me) return ack({ iceServers: [STUN] });
    ack({ iceServers: await iceServers(), sfu: sfuOn() });
  });
  // Cầu nối tới Cloudflare SFU: tạo phiên, gửi luồng của mình, nhận luồng của người khác, đàm phán lại, đóng luồng
  socket.on('sfu', async (q = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (!me || !sfuOn()) return ack({ error: 'off' });
    const R = rt(roomId); R.sfu ||= new Map();
    const mine = R.sfu.get(socket.id);
    try {
      if (q.a === 'new') {
        const j = await sfuApi('sessions/new', 'POST');
        R.sfu.set(socket.id, { sid: j.sessionId, tracks: [], ver: 0 });
        return ack({ ok: true });
      }
      if (!mine) return ack({ error: 'nosession' });
      const sid = encodeURIComponent(mine.sid);
      if (q.a === 'push') {
        const sdp = sdpOk(q.sdp), tracks = (Array.isArray(q.tracks) ? q.tracks : []).slice(0, 4)
          .filter((t) => /^[a-z]{1,8}$/.test(t?.trackName) && /^[\w-]{1,8}$/.test(String(t?.mid)))
          .map((t) => ({ location: 'local', mid: String(t.mid), trackName: t.trackName }));
        if (!sdp || !tracks.length) return ack({ error: 'bad' });
        const j = await sfuApi(`sessions/${sid}/tracks/new`, 'POST', { sessionDescription: sdp, tracks });
        mine.tracks = tracks.map((t) => t.trackName); mine.ver = Date.now();
        if (me.inCall) { me.sfu = mine.ver; io.to(roomId).emit('user-updated', strip(me)); }
        return ack({ sdp: j.sessionDescription });
      }
      if (q.a === 'pull') {
        const src = R.sfu.get(String(q.from)), who = R.users.get(String(q.from));
        if (!src || !who?.inCall || !src.tracks.length) return ack({ error: 'nosource' });
        const only = Array.isArray(q.only) ? src.tracks.filter((n) => q.only.includes(n)) : src.tracks;
        if (!only.length) return ack({ error: 'bad' });
        const j = await sfuApi(`sessions/${sid}/tracks/new`, 'POST', { tracks: only.map((n) => ({ location: 'remote', sessionId: src.sid, trackName: n })) });
        return ack({ sdp: j.sessionDescription, renego: !!j.requiresImmediateRenegotiation, ver: src.ver,
          tracks: (j.tracks || []).map((t) => ({ mid: t.mid, trackName: t.trackName, error: t.errorCode || null })) });
      }
      if (q.a === 'renego') {
        const sdp = sdpOk(q.sdp); if (!sdp) return ack({ error: 'bad' });
        await sfuApi(`sessions/${sid}/renegotiate`, 'PUT', { sessionDescription: sdp });
        return ack({ ok: true });
      }
      if (q.a === 'close') {
        const sdp = sdpOk(q.sdp), mids = (Array.isArray(q.mids) ? q.mids : []).slice(0, 40).map(String).filter((m) => /^[\w-]{1,8}$/.test(m));
        if (!sdp || !mids.length) return ack({ error: 'bad' });
        const j = await sfuApi(`sessions/${sid}/tracks/close`, 'PUT', { tracks: mids.map((mid) => ({ mid })), sessionDescription: sdp, force: false });
        return ack({ sdp: j.sessionDescription || null });
      }
      ack({ error: 'bad' });
    } catch (e) { console.log(`Cloudflare SFU lỗi (${q.a}): ${e.message}`); ack({ error: 'cf' }); }
  });
  socket.on('signal', ({ to, data } = {}) => {
    if (!me || !to || !rt(roomId).users.has(to)) return;
    io.to(to).emit('signal', { from: socket.id, data });
  });

  // ---------- Chat (nhóm + nhắn riêng) ----------
  socket.on('chat', (msg = {}, ack) => {
    if (!me) return;
    const R = rt(roomId);
    // tin gửi bù sau khi mất kết nối: máy chủ đã nhận rồi thì không đăng lần hai
    const dup = msg.cid && room.messages.slice(-200).find((x) => x.cid === clip(msg.cid, 24) && x.uid === me.uid);
    if (dup) return ack?.({ ok: true, id: dup.id });
    const type = msg.type === 'file' ? 'file' : 'text';
    let dm = null, toName = null;
    if (msg.to) {
      const peer = [...R.users.values()].sort((a, b) => !!a.away - !!b.away).find((u) => u.uid === msg.to);
      if (!peer || peer.uid === me.uid) return ack?.({ error: 'offline' });
      if (!room.settings.allowPrivate && !isMod(me) && !isMod(peer)) return ack?.({ error: 'noPrivate' });
      dm = [me.uid, peer.uid]; toName = peer.name;
    } else if (room.settings.allowChat === false && !isMod(me)) return ack?.({ error: 'noChat' });
    const m = {
      id: rid(), cid: clip(msg.cid, 24) || null, type, ts: Date.now(),
      from: me.id, uid: me.uid, name: me.name, color: me.color, lang: me.lang,
      text: clip(msg.text, 4000), replyTo: msg.replyTo ? clip(msg.replyTo, 20) : null,
      mentions: Array.isArray(msg.mentions) ? msg.mentions.slice(0, 30).map((x) => clip(x, 20)) : [],
      translations: {}, reactions: {},
    };
    if (dm) { m.dm = dm; m.toName = toName; }
    if (type === 'file') {
      const f = msg.file || {};
      if (!/^\/uploads\/[\w.-]+$/.test(f.url || '')) return ack?.({ error: 'bad' });
      m.file = { url: f.url, name: clip(f.name, 200), size: Number(f.size) || 0, mime: clip(f.mime, 100), voice: !!f.voice, w: num(f.w, 0, 20000), h: num(f.h, 0, 20000) };
    }
    if (type === 'text' && !m.text.trim()) return ack?.({ error: 'empty' });
    room.messages.push(m);
    if (room.messages.length > 1000) room.messages.shift();
    emitFor(roomId, m, 'chat', m);
    ack?.({ ok: true, id: m.id });
    notifyMention(room, me, m);
    if (m.text.trim()) {
      detectLang(m.text, m.lang).then((src) => {
        if (src !== m.lang && !m.deleted) { m.src = src; emitFor(roomId, m, 'chat-src', { id: m.id, src }); }
        translateMsg(m);
      });
    }
    saveRoom(room);
  });
  // ---------- Bình chọn và trắc nghiệm ----------
  socket.on('card-new', async ({ kind, data, cid } = {}, ack) => {
    if (!me || typeof ack !== 'function') return;
    if (kind === 'quiz' ? !isMod(me) : room.settings.allowChat === false && !isMod(me)) return ack({ error: 'no' });
    cid = clip(cid, 24) || null;
    const dup = cid && room.messages.slice(-200).find((x) => x.cid === cid && x.uid === me.uid);
    if (dup) return ack({ ok: true, id: dup.id });
    const c = kind === 'quiz' ? cards.quiz(data || {}) : cards.poll(data || {}); if (!c) return ack({ error: 'bad' });
    const { secret, ...pub } = c, r = room;
    const m = { id: rid(), cid, type: kind === 'quiz' ? 'quiz' : 'poll', ts: Date.now(), from: me.id, uid: me.uid, name: me.name, color: me.color, lang: me.lang, ...pub, replyTo: null, mentions: [], translations: {}, reactions: {} };
    if (secret) (r.quiz ||= {})[m.id] = secret;
    r.messages.push(m); if (r.messages.length > 1000) r.messages.shift();
    io.to(roomId).emit('chat', m); ack({ ok: true, id: m.id }); saveRoom(r);
    await cards.afterPost(r, m, targetLangs(roomId));
    if (!m.deleted) translateMsg(m);
  });
  const cardOf = (id) => me && room.messages.find((x) => x.id === id && (x.poll || x.quiz));
  const onCard = (ev, fn) => socket.on(ev, async (p, ack) => {
    if (!me || typeof ack !== 'function') return;
    try { ack(await fn(cardOf(p?.id), p || {})); } catch (e) { console.log(`${ev} lỗi: ${String(e.message).slice(0, 160)}`); ack({ error: 'fail' }); }
  });
  onCard('poll-vote', (m, p) => cards.vote(room, m, me, p.c));
  onCard('poll-tr', async (m) => (m?.poll ? { opts: await cards.tr(room, m, me.lang), lang: me.lang } : { error: 'gone' }));
  onCard('quiz-open', (m) => cards.open(room, m, me));
  onCard('quiz-save', (m, p) => cards.save(room, m, me, p.ans, !!p.submit));
  onCard('quiz-review', (m) => cards.review(room, m, me));
  socket.on('card-close', ({ id } = {}) => { if (me) cards.close(room, cardOf(id), me); });

  // Dịch nhanh trước (hiện ngay), rồi thay bằng bản dịch chất lượng cao khi có
  function translateMsg(m) {
    const ctx = ctxFor(room);
    const twoStep = providers.fast !== providers.quality;
    const src = m.src || m.lang;
    const langs = new Set(targetLangs(roomId, src, m.dm));
    if (src !== m.lang) langs.add(m.lang); // người gửi cũng có bản dịch sang ngôn ngữ của mình
    for (const to of langs) {
      let qDone = false;
      if (twoStep) {
        translate(m.text, src, to, { mode: 'fast', context: ctx })
          .then((tr) => { if (qDone) return; m.translations[to] = tr; emitFor(roomId, m, 'chat-translation', { id: m.id, lang: to, text: tr, draft: true }); })
          .catch(() => {});
      }
      translate(m.text, src, to, { mode: 'quality', context: ctx })
        .then((tr) => { qDone = true; m.translations[to] = tr; saveRoom(room); emitFor(roomId, m, 'chat-translation', { id: m.id, lang: to, text: tr }); })
        .catch(() => { if (!m.translations[to]) emitFor(roomId, m, 'chat-translation', { id: m.id, lang: to, error: true }); });
    }
  }

  socket.on('del-msg', ({ id } = {}) => {
    if (!me) return;
    const m = room.messages.find((x) => x.id === id);
    if (!m || m.type === 'system' || m.deleted) return;
    if (m.uid !== me.uid && !(isMod(me) && !m.dm)) return;
    Object.assign(m, { deleted: true, text: '', file: null, translations: {}, reactions: {}, mentions: [], delBy: m.uid === me.uid ? null : me.name });
    cards.drop(room, m);
    delete room.annotations[m.id];
    const pi = room.pins.indexOf(m.id);
    if (pi >= 0) { room.pins.splice(pi, 1); io.to(roomId).emit('pins', { pins: room.pins, by: me.name, pinned: false }); }
    saveRoom(room);
    emitFor(roomId, m, 'msg-deleted', { id: m.id, delBy: m.delBy });
  });

  socket.on('react', ({ id, emoji } = {}) => {
    if (!me) return;
    const m = room.messages.find((x) => x.id === id);
    emoji = clip(emoji, 8);
    if (!m || !emoji || m.deleted || !canSee(m, me)) return;
    const l = (m.reactions[emoji] ||= []);
    const i = l.indexOf(me.name);
    if (i >= 0) l.splice(i, 1); else l.push(me.name);
    if (!l.length) delete m.reactions[emoji];
    saveRoom(room);
    emitFor(roomId, m, 'reactions', { id, reactions: m.reactions });
  });
  socket.on('pin', ({ id } = {}) => {
    const m = me && room.messages.find((x) => x.id === id);
    if (!m || m.dm || m.deleted) return;
    const i = room.pins.indexOf(id);
    if (i >= 0) room.pins.splice(i, 1); else room.pins.push(id);
    saveRoom(room);
    io.to(roomId).emit('pins', { pins: room.pins, by: me.name, pinned: i < 0 });
  });
  // ---------- Biên bản AI của phiên họp đang diễn ra ----------
  socket.on('minutes', async ({ force } = {}, ack) => {
    if (!me || typeof ack !== 'function') return;
    try { ack(await liveMinutes(room, me.lang, !!force)); }
    catch (e) { ack({ error: e.code || 'fail', detail: e.code ? undefined : String(e.message).slice(0, 200) }); }
  });


  // ---------- Vào trễ: AI tóm tắt phần đã diễn ra ----------
  socket.on('catchup', async (_x, ack) => {
    if (!me || typeof ack !== 'function') return;
    const ms = room.meeting; if (!ms) return ack({ error: 'nomeeting' });
    ms.catchups ||= {};
    const until = me.joinedAt;
    const n = minutes.timeline(ms, room.messages).filter((l) => l.ts <= until).length;
    const key = `${me.lang}:${n}`;
    if (ms.catchups[key]) return ack({ text: ms.catchups[key] });
    try {
      const r = await minutes.catchup({ session: ms, messages: room.messages, title: room.title, lang: me.lang, until });
      ms.catchups = { [key]: r.text }; bump('ai');
      ack({ text: r.text });
    } catch (e) { if (!e.code) console.log(`Tóm tắt vào trễ lỗi: ${String(e.message).slice(0, 300)}`); ack({ error: e.code || 'fail' }); }
  });

  // ---------- Hỏi AI về các cuộc họp của phòng ----------
  socket.on('ask-ai', async ({ q } = {}, ack) => {
    if (!me || typeof ack !== 'function') return;
    const question = clip(q, 500).trim(); if (!question) return ack({ error: 'empty' });
    if (!minutes.available()) return ack({ error: 'noai' });
    const day = today(), bk = `${roomId}:${me.uid}`, b = askBudget.get(bk) || { n: 0, day };
    if (b.day !== day) { b.n = 0; b.day = day; }
    if (++b.n > 60) return ack({ error: 'limit' });
    askBudget.set(bk, b);
    const fake = { startedAt: 0, speech: room.meeting?.speech || [] };
    const history = minutes.timeline(fake, room.messages.filter((m) => !m.dm || m.dm.includes(me.uid))).slice(-700);
    const notes = [];
    for (const [msgId, list] of Object.entries(room.annotations || {})) {
      const f = room.messages.find((m) => m.id === msgId); if (!f || f.deleted || !canSee(f, me)) continue;
      for (const sh of list) if (sh.text && ['pin', 'area', 'fix'].includes(sh.tool)) notes.push(`[${f.file?.name}] #${sh.n} ${sh.name}${sh.tool === 'fix' ? ` (suggested edit, ${sh.status})` : ''}: ${sh.text}${(sh.replies || []).map((r) => ` / ${r.name}: ${r.text}`).join('')}`);
    }
    const mn = room.meeting?.minutes?.[me.lang] || Object.values(room.meeting?.minutes || {})[0];
    const md = mn?.ai ? mn.data : null;
    const minutesText = md ? [md.summary, ...(md.decisions || []).map((x) => `Decision: ${x}`), ...(md.tasks || []).map((x) => `Task: ${x.task} — ${x.owner || 'unassigned'} ${x.deadline || ''}`)].join('\n') : '';
    const taskText = (room.tasks || []).map((x) => `Action item: ${x.task} — owner ${x.owner || 'unassigned'}, due ${x.deadline || (x.dueAt ? new Date(x.dueAt).toISOString().slice(0, 10) : 'none')}, ${x.done ? 'done' : 'open'}`).join('\n');
    try {
      const text = await minutes.ask({ question, lang: me.lang, title: room.title, tz: room.meeting?.tz, history, notes: notes.slice(-150).join('\n'), minutesText: [minutesText, taskText].filter(Boolean).join('\n') });
      bump('ai'); ack({ text });
    } catch (e) { if (!e.code) console.log(`Hỏi AI lỗi: ${String(e.message).slice(0, 300)}`); ack({ error: e.code || 'fail' }); }
  });

  // ---------- Việc cần làm (từ biên bản), nhắc qua email / Zalo ----------
  const emitTasks = () => { saveRoom(room); io.to(roomId).emit('tasks', room.tasks); };
  const cleanTask = (x, cur = {}) => ({
    ...cur,
    task: x.task !== undefined ? clip(x.task, 300).trim() : cur.task,
    owner: x.owner !== undefined ? clip(x.owner, 60).trim() : cur.owner || '',
    deadline: x.deadline !== undefined ? clip(x.deadline, 60).trim() : cur.deadline || '',
    dueAt: x.due !== undefined ? (dueFromDate(String(x.due)) || 0) : cur.dueAt || 0,
    email: x.email !== undefined ? (minutes.EMAIL_RE.test(String(x.email).trim()) ? String(x.email).trim().toLowerCase() : '') : cur.email || '',
    phone: x.phone !== undefined ? zalo.normPhone(x.phone) : cur.phone || '',
  });
  socket.on('tasks-from-minutes', async (_x, ack) => {
    if (!me || !isMod(me)) return ack?.({ error: 'forbidden' });
    try {
      const { minutes: mn } = await liveMinutes(room, me.lang, false);
      const list = mn?.data?.tasks || [];
      room.tasks ||= [];
      let added = 0;
      for (const x of list) {
        if (!x.task || room.tasks.some((y) => y.task.toLowerCase() === x.task.toLowerCase())) continue;
        const who = Object.entries(room.meeting?.participants || {}).find(([, p]) => p.name === x.owner);
        room.tasks.push({ id: rid(6), ...cleanTask({ task: x.task, owner: x.owner, deadline: x.deadline, due: x.due_date }), ownerUid: who?.[0] || null, done: false, ts: Date.now(), by: me.name, meetingId: room.meeting?.id || null });
        added++;
      }
      if (room.tasks.length > 200) room.tasks = room.tasks.slice(-200);
      emitTasks(); ack?.({ ok: true, added });
    } catch (e) { ack?.({ error: e.code || 'fail' }); }
  });
  socket.on('task-add', (x = {}, ack) => {
    if (!me || !isMod(me)) return ack?.({ error: 'forbidden' });
    const tk = { id: rid(6), ...cleanTask(x), done: false, ts: Date.now(), by: me.name };
    if (!tk.task) return ack?.({ error: 'empty' });
    (room.tasks ||= []).push(tk); emitTasks(); ack?.({ ok: true, id: tk.id });
  });
  socket.on('task-update', (x = {}, ack) => {
    const tk = me && (room.tasks || []).find((y) => y.id === x.id); if (!tk) return ack?.({ error: 'notfound' });
    const mine = tk.ownerUid ? tk.ownerUid === me.uid : tk.owner && tk.owner === me.name;
    if (!isMod(me) && !mine) return ack?.({ error: 'forbidden' });
    if (typeof x.done === 'boolean') { tk.done = x.done; tk.doneBy = x.done ? me.name : null; tk.doneAt = x.done ? Date.now() : null; }
    if (isMod(me)) {
      const before = tk.dueAt;
      Object.assign(tk, cleanTask(x, tk));
      if (tk.dueAt !== before) { tk.remindedAt = null; tk.overdueAt = null; }
    }
    emitTasks(); ack?.({ ok: true });
  });
  socket.on('task-del', ({ id } = {}) => {
    if (!me || !isMod(me)) return;
    room.tasks = (room.tasks || []).filter((y) => y.id !== id); emitTasks();
  });
  socket.on('task-remind', async ({ id } = {}, ack) => {
    const tk = me && isMod(me) && (room.tasks || []).find((y) => y.id === id); if (!tk) return ack?.({ error: 'forbidden' });
    if (!tk.email && !tk.phone) return ack?.({ error: 'nocontact' });
    ack?.((await remindTask(room, tk, tk.dueAt && Date.now() > tk.dueAt)) ? { ok: true } : { error: 'fail' });
  });

  socket.on('translate', async ({ text, from, to } = {}, ack) => {
    if (!me) return;
    try { ack?.({ text: await translate(clip(text, 4000), validLang(from), validLang(to), { mode: 'quality', context: ctxFor(room) }) }); }
    catch (e) { ack?.({ error: e.message }); }
  });

  // ---------- Chú thích trực tiếp lên ảnh (realtime) ----------
  const annMsg = (msgId) => {
    const m = me && room.messages.find((x) => x.id === msgId);
    return m && !m.deleted && m.type === 'file' && isAnnFile(m.file) && canSee(m, me) ? m : null;
  };
  const annRoom = (msgId) => `ann:${roomId}:${msgId}`;
  // đang họp mà mở file chung: mời những người trong cuộc gọi chưa mở vào xem cùng (mỗi file tối đa một lần mỗi phút)
  const tellOpen = (m, sioRoom) => {
    const r = rt(roomId), live = r.users.get(me.id); if (!live?.inCall || m.dm) return;
    r.fileTold ||= new Map(); if (Date.now() - (r.fileTold.get(m.id) || 0) < 60e3) return; r.fileTold.set(m.id, Date.now());
    const inside = io.sockets.adapter.rooms.get(sioRoom) || new Set();
    for (const u of r.users.values()) if (u.inCall && u.id !== me.id && !inside.has(u.id)) io.to(u.id).emit('file-open', { msgId: m.id, name: me.name, file: m.file.name });
  };
  const viewers = (msgId) => [...(io.sockets.adapter.rooms.get(annRoom(msgId)) || [])].map((sid) => rt(roomId).users.get(sid)).filter(Boolean).map((u) => ({ id: u.id, name: u.name, color: u.color }));
  socket.on('ann-open', ({ msgId } = {}, ack) => {
    const m = annMsg(msgId); if (!m) return ack?.({ error: 'notfound' });
    socket.join(annRoom(msgId)); annOpen.add(msgId);
    ack?.({ shapes: room.annotations[msgId] || [] }); tellOpen(m, annRoom(msgId));
    io.to(annRoom(msgId)).emit('ann-viewers', { msgId, viewers: viewers(msgId) });
    // dịch bù: góp ý viết trước khi người này vào phòng chưa có bản ngôn ngữ của họ
    const to = me.lang;
    const fill = (s, target, rid) => {
      if (!target?.text || !target.lang || target.lang === to) return;
      target.translations ||= {};
      if (target.translations[to] || annFilling.has(`${target.id || s.id}:${to}`)) return;
      const key = `${target.id || s.id}:${to}`; annFilling.add(key);
      translate(target.text, target.lang, to, { mode: 'quality', context: ctxFor(room) })
        .then((tr) => { target.translations[to] = tr; saveRoom(room); emitFor(roomId, m, 'ann-tr', { msgId: m.id, id: s.id, rid, lang: to, text: tr }); })
        .catch(() => {}).finally(() => annFilling.delete(key));
    };
    for (const s of room.annotations[msgId] || []) { fill(s, s, null); for (const r of s.replies || []) fill(s, r, r.id); }
  });
  socket.on('ann-close', ({ msgId } = {}) => {
    if (!annOpen.delete(msgId)) return;
    socket.leave(annRoom(msgId));
    io.to(annRoom(msgId)).emit('ann-viewers', { msgId, viewers: viewers(msgId) });
  });
  socket.on('ann-add', ({ msgId, shape } = {}, ack) => {
    const m = annMsg(msgId); if (!m || !shape) return ack?.({ error: 'notfound' });
    if (room.settings.allowAnnotate === false && !isMod(me) && m.uid !== me.uid) return ack?.({ error: 'noAnnotate' });
    if (!ANN_TOOLS.has(shape.tool) || !Array.isArray(shape.pts)) return ack?.({ error: 'bad' });
    const list = (room.annotations[msgId] ||= []);
    if (list.length >= 600) return ack?.({ error: 'full' });
    const s = {
      id: rid(5), tool: shape.tool, uid: me.uid, name: me.name, ts: Date.now(),
      color: /^#[0-9a-f]{6}$/i.test(shape.color) ? shape.color : '#ff3b30',
      w: num(shape.w, 0.5, 400), pts: shape.pts.slice(0, 4000).map((v) => Math.round(num(v, -1e5, 1e5) * 10) / 10),
    };
    if (s.tool === 'text' || ANN_NOTES.has(s.tool)) {
      s.text = clip(shape.text, 1000).trim(); s.lang = me.lang; s.translations = {};
      if (!s.text) return ack?.({ error: 'empty' });
      if (ANN_NOTES.has(s.tool)) {
        s.n = list.filter((x) => ANN_NOTES.has(x.tool)).reduce((a, x) => Math.max(a, x.n || 0), 0) + 1;
        s.replies = []; s.resolved = false;
        if (s.tool === 'fix') s.status = 'open'; // open | accepted | rejected
      }
    }
    list.push(s); saveRoom(room);
    emitFor(roomId, m, 'ann-added', { msgId, shape: s });
    ack?.({ ok: true, id: s.id });
    if (s.text) annTranslate(m, s, s, null);
  });
  const annTranslate = (m, s, target, rid) => {
    for (const to of targetLangs(roomId, target.lang, m.dm)) {
      translate(target.text, target.lang, to, { mode: 'quality', context: ctxFor(room) })
        .then((tr) => { target.translations[to] = tr; saveRoom(room); emitFor(roomId, m, 'ann-tr', { msgId: m.id, id: s.id, rid, lang: to, text: tr }); })
        .catch(() => {});
    }
  };
  // trả lời một bình luận (mọi người được chú thích đều trả lời được)
  socket.on('ann-reply', ({ msgId, id, text } = {}, ack) => {
    const m = annMsg(msgId); if (!m) return ack?.({ error: 'notfound' });
    if (room.settings.allowAnnotate === false && !isMod(me) && m.uid !== me.uid) return ack?.({ error: 'noAnnotate' });
    const s = (room.annotations[msgId] || []).find((x) => x.id === id && ANN_NOTES.has(x.tool));
    const tx = clip(text, 1000).trim();
    if (!s || !tx) return ack?.({ error: 'bad' });
    s.replies ||= [];
    if (s.replies.length >= 100) return ack?.({ error: 'full' });
    const r = { id: rid(5), uid: me.uid, name: me.name, color: me.color, text: tx, lang: me.lang, translations: {}, ts: Date.now() };
    s.replies.push(r); saveRoom(room);
    emitFor(roomId, m, 'ann-updated', { msgId, shape: s });
    ack?.({ ok: true });
    annTranslate(m, s, r, r.id);
  });
  // đánh dấu đã xử lý / mở lại; với đề xuất sửa: chấp nhận / từ chối (người tải file, chủ phòng, hoặc người đề xuất)
  socket.on('ann-status', ({ msgId, id, resolved, status } = {}) => {
    const m = annMsg(msgId); if (!m) return;
    const s = (room.annotations[msgId] || []).find((x) => x.id === id && ANN_NOTES.has(x.tool)); if (!s) return;
    const owner = isMod(me) || m.uid === me.uid;
    if (!owner && s.uid !== me.uid) return;
    if (typeof resolved === 'boolean') { s.resolved = resolved; s.resolvedBy = resolved ? me.name : null; }
    if (s.tool === 'fix' && owner && ['open', 'accepted', 'rejected'].includes(status)) { s.status = status; s.resolved = status !== 'open'; s.resolvedBy = status !== 'open' ? me.name : null; }
    saveRoom(room);
    emitFor(roomId, m, 'ann-updated', { msgId, shape: s });
  });

  // ---------- AI rà tài liệu: tạo góp ý trên bảng trắng ----------
  socket.on('ann-ai-review', async ({ msgId, lines, focus } = {}, ack) => {
    const m = annMsg(msgId); if (!m) return ack?.({ error: 'notfound' });
    if (room.settings.allowAnnotate === false && !isMod(me) && m.uid !== me.uid) return ack?.({ error: 'noAnnotate' });
    if (!minutes.available()) return ack?.({ error: 'noai' });
    if (reviewing.has(msgId)) return ack?.({ error: 'busy' });
    const L = (Array.isArray(lines) ? lines : []).slice(0, 1500).map((l) => ({
      page: num(l.page, 1, 300), text: clip(l.text, 400).trim(),
      x: num(l.x, -1e5, 1e5), y: num(l.y, -1e5, 1e6), w: num(l.w, 0, 1e5), h: num(l.h, 0, 1e4),
    })).filter((l) => l.text);
    if (!L.length) return ack?.({ error: 'notext' });
    reviewing.add(msgId);
    io.to(annRoom(msgId)).emit('ann-ai', { msgId, busy: true, by: me.name });
    try {
      const items = await minutes.reviewDoc({ lines: L, lang: me.lang, focus: clip(focus, 300), glossary: adminSettings().glossary });
      bump('ai');
      const list = (room.annotations[msgId] ||= []);
      let n = list.filter((x) => ANN_NOTES.has(x.tool)).reduce((a, x) => Math.max(a, x.n || 0), 0);
      const added = [];
      for (const it of items) {
        if (list.length >= 600) break;
        const l = L[it.line];
        const fix = it.kind === 'fix' && it.replacement.trim();
        const pad = 3;
        const s = {
          id: rid(5), tool: fix ? 'fix' : 'area', uid: 'ai', name: 'PolyMeet AI', ai: true, ts: Date.now(), color: '#7c4dff', w: 2,
          pts: [l.x - pad, l.y - pad, l.x + l.w + pad, l.y + l.h + pad].map((v) => Math.round(v * 10) / 10),
          text: clip(fix ? it.replacement : it.comment, 1000).trim(), lang: fix ? m.lang || me.lang : me.lang, translations: {},
          n: ++n, replies: [], resolved: false,
        };
        if (fix) {
          s.status = 'open';
          s.replies.push({ id: rid(5), uid: 'ai', name: 'PolyMeet AI', color: '#7c4dff', text: clip(it.comment, 1000), lang: me.lang, translations: {}, ts: Date.now() });
        }
        list.push(s); added.push(s);
        emitFor(roomId, m, 'ann-added', { msgId, shape: s });
      }
      saveRoom(room);
      for (const s of added) { if (!s.ai || s.tool !== 'fix') annTranslate(m, s, s, null); for (const r of s.replies) annTranslate(m, s, r, r.id); }
      ack?.({ ok: true, n: added.length });
    } catch (e) { if (!e.code) console.log(`AI rà tài liệu lỗi: ${String(e.message).slice(0, 300)}`); ack?.({ error: e.code || 'fail' }); }
    finally { reviewing.delete(msgId); io.to(annRoom(msgId)).emit('ann-ai', { msgId, busy: false }); }
  });

  // ---------- Xuất bản PDF đã áp dụng các đề xuất sửa được chấp nhận ----------
  socket.on('ann-revise', async ({ msgId } = {}, ack) => {
    const m = annMsg(msgId); if (!m) return ack?.({ error: 'notfound' });
    if (!isMod(me) && m.uid !== me.uid) return ack?.({ error: 'forbidden' });
    if (!/pdf/.test(m.file.mime || '') && !/\.pdf$/i.test(m.file.name || '')) return ack?.({ error: 'notpdf' });
    const fixes = (room.annotations[msgId] || []).filter((x) => x.tool === 'fix' && x.status === 'accepted').sort((a, b) => a.n - b.n);
    if (!fixes.length) return ack?.({ error: 'nofix' });
    const src = path.join(UPLOAD_DIR, path.basename(m.file.url));
    if (!fs.existsSync(src)) return ack?.({ error: 'gone' });
    const vi = me.lang === 'vi';
    const rootId = m.file.rev?.of || m.id;
    const ver = room.messages.filter((x) => x.file?.rev?.of === rootId && !x.deleted).length + 2;
    try {
      const { bytes, marks, applied } = await applyFixes(src, fixes, {
        title: vi ? `Tổng hợp thay đổi — bản ${ver}` : `Summary of changes — version ${ver}`,
        sub: vi ? `Bản này áp dụng ${fixes.length} đề xuất sửa đã được chấp nhận trên bảng trắng PolyMeet (${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}). Chỗ đã sửa có vạch cam ở lề trái kèm số đề xuất.` : `This version applies ${fixes.length} accepted suggested edits from the PolyMeet whiteboard (${new Date().toUTCString()}). Edited spots have an orange bar in the left margin with the suggestion number.`,
        no: vi ? 'Số' : 'No.', page: vi ? 'Trang' : 'Page', by: vi ? 'Người đề xuất' : 'Suggested by', text: vi ? 'Nội dung sau khi sửa' : 'New text',
        source: `PolyMeet · ${m.file.name}`,
      });
      const base = m.file.name.replace(/(\s*\(v\d+\))?\.pdf$/i, '');
      const fname = `${Date.now()}-${rid(8)}.pdf`;
      fs.writeFileSync(path.join(UPLOAD_DIR, fname), bytes);
      const nm = {
        id: rid(), cid: null, type: 'file', ts: Date.now(), from: me.id, uid: me.uid, name: me.name, color: me.color, lang: me.lang,
        text: '', replyTo: m.id, mentions: [], translations: {}, reactions: {},
        file: { url: `/uploads/${fname}`, name: clip(`${base} (v${ver}).pdf`, 200), size: bytes.length, mime: 'application/pdf', rev: { of: rootId, prev: m.id, v: ver, n: fixes.length, applied, marks } },
      };
      if (m.dm) { nm.dm = m.dm; nm.toName = m.toName; }
      room.messages.push(nm);
      if (room.messages.length > 1000) room.messages.shift();
      saveRoom(room);
      emitFor(roomId, nm, 'chat', nm);
      ack?.({ ok: true, id: nm.id, applied, total: fixes.length });
    } catch (e) { console.log(`Xuất PDF đã sửa lỗi: ${String(e.message).slice(0, 200)}`); ack?.({ error: 'fail' }); }
  });
  socket.on('ann-del', ({ msgId, id } = {}) => {
    const m = annMsg(msgId); if (!m) return;
    const list = room.annotations[msgId] || [];
    const i = list.findIndex((x) => x.id === id);
    if (i < 0 || (list[i].uid !== me.uid && !isMod(me) && m.uid !== me.uid)) return;
    list.splice(i, 1); saveRoom(room);
    emitFor(roomId, m, 'ann-deleted', { msgId, id });
  });
  // cục tẩy cắt một nét vẽ tay thành các đoạn còn lại (mã đoạn do máy người tẩy đặt để tẩy liên tục không phải chờ)
  socket.on('ann-cut', ({ msgId, id, parts } = {}) => {
    const m = annMsg(msgId); if (!m || !Array.isArray(parts) || parts.length > 60) return;
    const list = room.annotations[msgId] || [];
    const i = list.findIndex((x) => x.id === id);
    if (i < 0 || !['pen', 'hl'].includes(list[i].tool) || (list[i].uid !== me.uid && !isMod(me) && m.uid !== me.uid)) return;
    const o = list[i], used = new Set(list.map((x) => x.id));
    const out = [];
    for (const p of parts) {
      if (!p || typeof p.id !== 'string' || !/^[a-z0-9]{4,20}$/i.test(p.id) || used.has(p.id) || !Array.isArray(p.pts) || p.pts.length < 4) continue;
      used.add(p.id);
      out.push({ ...o, id: p.id, pts: p.pts.slice(0, 4000 - (p.pts.length % 2)).map((v) => Math.round(num(v, -1e5, 1e5) * 10) / 10) });
    }
    list.splice(i, 1, ...out); saveRoom(room);
    emitFor(roomId, m, 'ann-cut', { msgId, id, parts: out });
  });
  socket.on('ann-clear', ({ msgId } = {}) => {
    const m = annMsg(msgId); if (!m || (!isMod(me) && m.uid !== me.uid)) return;
    delete room.annotations[msgId]; saveRoom(room);
    emitFor(roomId, m, 'ann-cleared', { msgId, by: me.name });
  });
  // nét đang vẽ dở, con trỏ, bút laser: gửi ngay cho người cùng xem, không lưu
  socket.on('ann-live', ({ msgId, kind, data } = {}) => {
    if (!annOpen.has(msgId) || !['cursor', 'laser', 'draft', 'end', 'view', 'present'].includes(kind)) return;
    const d = data && typeof data === 'object' ? data : {};
    const safe = { x: num(d.x, -1e5, 1e5), y: num(d.y, -1e5, 1e5) };
    if (kind === 'view') Object.assign(safe, { w: num(d.w, 1, 1e6) }); // vùng người dẫn dắt đang xem (tâm + bề rộng)
    if (kind === 'present') safe.on = !!d.on;
    if (kind === 'draft') Object.assign(safe, { tool: ANN_TOOLS.has(d.tool) ? d.tool : 'pen', color: /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#ff3b30', w: num(d.w, 0.5, 400), pts: Array.isArray(d.pts) ? d.pts.slice(0, 4000).map((v) => num(v, -1e5, 1e5)) : [] });
    socket.to(annRoom(msgId)).volatile.emit('ann-live', { msgId, from: me.id, name: me.name, color: me.color, kind, data: safe });
  });

  // ---------- Phụ đề: câu dở -> dịch nhanh; câu hoàn chỉnh -> dịch chất lượng có streaming ----------
  const onCaption = ({ seg, text, final, v } = {}) => {
    if (!me || !me.inCall) return;
    text = clip(text, 1000).trim();
    if (!text) return;
    const payload = { from: me.id, name: me.name, color: me.color, srcLang: me.lang, voice: me.voice, seg: clip(seg, 40), final: !!final, v: Number(v) || 0 };
    io.to(roomId).emit('caption', { ...payload, text });
    if (final) notifyMention(room, me, { text });
    if (final && room.meeting) { room.meeting.speech.push({ ts: Date.now(), name: me.name, uid: me.uid, lang: me.lang, text }); if (room.meeting.speech.length > 5000) room.meeting.speech.shift(); saveRoom(room); }
    const ctx = ctxFor(room);
    for (const to of targetLangs(roomId, me.lang)) {
      if (!final) { interim(to, payload, text, ctx); continue; }
      const st = itr.get(to); if (st?.next?.payload.seg === payload.seg) st.next = null;
      translate(text, me.lang, to, {
        mode: 'quality', context: ctx,
        onPartial: (p) => io.to(roomId).emit('caption-translation', { ...payload, lang: to, text: p, partial: true }),
      })
        .then((tr) => io.to(roomId).emit('caption-translation', { ...payload, lang: to, text: tr, done: true }))
        .catch(() => io.to(roomId).emit('caption-translation', { ...payload, lang: to, text: null, error: true, done: true }));
    }
  };
  socket.on('caption', onCaption);
  // Nghe giọng ở máy chủ: trình duyệt gửi từng câu (đoạn tiếng), máy chủ đổi thành chữ rồi đi tiếp như phụ đề thường.
  // Nhiều câu nghe song song nhưng phát ra theo đúng thứ tự đã nói.
  let sttChain = Promise.resolve(), sttLast = '', sttBusy = 0;
  socket.on('stt-audio', (q = {}) => {
    if (!me || !me.inCall || !stt.provider()) return;
    const buf = Buffer.isBuffer(q.buf) ? q.buf : q.buf instanceof ArrayBuffer ? Buffer.from(q.buf) : null;
    if (!buf || buf.length < 1500 || buf.length > 900000 || sttBusy >= 5) return;
    sttBusy++;
    const seg = clip(q.seg, 40), job = stt.transcribe(buf, { mime: clip(q.mime, 60), lang: me.lang, prompt: sttLast })
      .catch((e) => { console.log(`Nghe giọng lỗi: ${e.message}`); return ''; });
    sttChain = sttChain.then(() => job).then((text) => {
      sttBusy--;
      if (text && me?.inCall) { sttLast = text; onCaption({ seg, text, final: true, v: 1 }); }
    });
  });
  // Mỗi ngôn ngữ đích: 1 yêu cầu đang chạy + chỉ giữ bản mới nhất đang chờ -> không dồn ứ, luôn bám sát lời nói
  function interim(to, payload, text, ctx) {
    let st = itr.get(to);
    if (!st) itr.set(to, (st = { busy: false, next: null }));
    if (st.busy) { st.next = { payload, text }; return; }
    st.busy = true;
    translate(text, payload.srcLang, to, { mode: 'fast', context: ctx })
      .then((tr) => io.to(roomId).emit('caption-translation', { ...payload, lang: to, text: tr }))
      .catch(() => {})
      .finally(() => {
        st.busy = false;
        if (st.next) { const n = st.next; st.next = null; interim(to, n.payload, n.text, ctx); }
      });
  }

  socket.on('typing', (x) => {
    if (!me) return;
    const on = typeof x === 'object' ? !!x?.on : !!x;
    const to = typeof x === 'object' ? x?.to : null;
    const ev = { id: me.id, uid: me.uid, name: me.name, on, dm: !!to };
    if (!to) return socket.to(roomId).emit('typing', ev);
    for (const u of rt(roomId).users.values()) if (u.uid === to) io.to(u.id).emit('typing', ev);
  });
  socket.on('emoji', (e) => { if (me) io.to(roomId).emit('emoji', { from: me.id, name: me.name, emoji: clip(e, 8) }); });

  // ================= Sửa chung Word / Excel =================
  const docMsg = (msgId) => {
    const m = me && room.messages.find((x) => x.id === msgId);
    return m && !m.deleted && m.type === 'file' && docedit.kindOf(m.file) && canSee(m, me) ? m : null;
  };
  const docRoom = (msgId) => `doc:${roomId}:${msgId}`;
  const docKey = (msgId) => `${roomId}:${msgId}`;
  const docCanEdit = (m) => room.settings?.allowAnnotate !== false || isMod(me) || m.uid === me.uid;
  const docViewers = (msgId) => [...(io.sockets.adapter.rooms.get(docRoom(msgId)) || [])].map((sid) => rt(roomId).users.get(sid)).filter(Boolean).map((u) => ({ id: u.id, uid: u.uid, name: u.name, color: u.color }));
  const docJoined = new Set();
  const pub = (st) => (st.kind === 'sheet' ? { kind: 'sheet', sheets: st.sheets.map(({ dirty, ...x }) => x) } : st);
  socket.on('doc-open', async ({ msgId } = {}, ack) => {
    const m = docMsg(msgId); if (!m) return ack?.({ error: 'notfound' });
    try {
      const st = await docGet(docKey(msgId), m);
      socket.join(docRoom(msgId)); docJoined.add(msgId);
      ack?.({ state: pub(st), canEdit: docCanEdit(m), canPost: isMod(me) || m.uid === me.uid });
      io.to(docRoom(msgId)).emit('doc-viewers', { msgId, viewers: docViewers(msgId) }); tellOpen(m, docRoom(msgId));
    } catch (e) { console.log(`Mở file sửa lỗi: ${String(e.message).slice(0, 200)}`); ack?.({ error: e.code || 'fail' }); }
  });
  socket.on('doc-close', ({ msgId } = {}) => {
    socket.leave(docRoom(msgId)); docJoined.delete(msgId);
    io.to(docRoom(msgId)).emit('doc-viewers', { msgId, viewers: docViewers(msgId) });
  });
  socket.on('doc-cells', ({ msgId, cells } = {}) => {
    const m = docMsg(msgId); const d = docs.get(docKey(msgId));
    if (!m || !d?.state || d.state.kind !== 'sheet' || !docCanEdit(m) || !Array.isArray(cells)) return;
    const ok = [];
    for (const x of cells.slice(0, 20000)) {
      if (!Array.isArray(x)) continue;
      const [si, k, v] = x; const sh = d.state.sheets[si];
      if (!sh || typeof k !== 'string' || !/^\d{1,4},\d{1,3}$/.test(k)) continue;
      const [r, c] = k.split(',').map(Number);
      if (r >= docedit.MAX_ROWS || c >= docedit.MAX_COLS) continue;
      const val = v == null ? '' : typeof v === 'number' ? v : String(v).slice(0, 4000);
      if (val === '') delete sh.cells[k]; else sh.cells[k] = val;
      sh.dirty ||= {}; sh.dirty[k] = 1;
      sh.rows = Math.max(sh.rows, r + 1); sh.cols = Math.max(sh.cols, c + 1);
      ok.push([si, k, val]);
    }
    if (!ok.length) return;
    d.state.edited = Date.now(); docSaveLater(docKey(msgId));
    socket.to(docRoom(msgId)).emit('doc-cells', { msgId, cells: ok, by: me.name, uid: me.uid });
  });
  socket.on('doc-sheet', ({ msgId, name } = {}) => {
    const m = docMsg(msgId); const d = docs.get(docKey(msgId));
    if (!m || !d?.state || d.state.kind !== 'sheet' || !docCanEdit(m) || d.state.sheets.length >= 30) return;
    const nm = clip(String(name || '').replace(/[\\/?*[\]:]/g, ''), 31) || `Sheet${d.state.sheets.length + 1}`;
    if (d.state.sheets.some((x) => x.name === nm)) return;
    d.state.sheets.push({ name: nm, cells: {}, rows: 0, cols: 0, widths: [], merges: [], dirty: {} });
    docSaveLater(docKey(msgId));
    io.to(docRoom(msgId)).emit('doc-sheet', { msgId, name: nm });
  });
  socket.on('doc-blocks', ({ msgId, order, blocks } = {}) => {
    const m = docMsg(msgId); const d = docs.get(docKey(msgId));
    if (!m || !d?.state || d.state.kind !== 'doc' || !docCanEdit(m)) return;
    const st = d.state; const out = {};
    if (blocks && typeof blocks === 'object') for (const [id, h] of Object.entries(blocks).slice(0, 3000)) {
      if (!/^[\w-]{1,24}$/.test(id) || typeof h !== 'string') continue;
      st.blocks[id] = out[id] = cleanHtml(h);
    }
    if (Array.isArray(order) && order.length <= 20000 && order.every((x) => typeof x === 'string' && /^[\w-]{1,24}$/.test(x))) {
      st.order = order.filter((id) => st.blocks[id] != null);
      for (const id of Object.keys(st.blocks)) if (!st.order.includes(id)) delete st.blocks[id];
    }
    st.edited = Date.now(); docSaveLater(docKey(msgId));
    socket.to(docRoom(msgId)).emit('doc-blocks', { msgId, order: Array.isArray(order) ? st.order : null, blocks: out, by: me.name, uid: me.uid });
  });
  socket.on('doc-sel', ({ msgId, sel } = {}) => {
    if (!docJoined.has(msgId) || !sel || typeof sel !== 'object') return;
    const s = { si: Number(sel.si) || 0, k: typeof sel.k === 'string' ? sel.k.slice(0, 12) : null, b: typeof sel.b === 'string' ? sel.b.slice(0, 24) : null };
    socket.to(docRoom(msgId)).emit('doc-sel', { msgId, id: me.id, name: me.name, color: me.color, sel: s });
  });
  socket.on('doc-save', async ({ msgId, post } = {}, ack) => {
    const m = docMsg(msgId); if (!m) return ack?.({ error: 'notfound' });
    try {
      const st = await docGet(docKey(msgId), m);
      const src = path.join(UPLOAD_DIR, path.basename(m.file.url));
      const { buf, ext, mime } = await docedit.build(st, src, m.file);
      const rootId = m.file.rev?.of || m.id;
      const ver = room.messages.filter((x) => x.file?.rev?.of === rootId && !x.deleted).length + 2;
      const base = m.file.name.replace(/(\s*\(v\d+\))?\.\w+$/i, '');
      const fname = `${Date.now()}-${rid(8)}.${ext}`;
      fs.writeFileSync(path.join(UPLOAD_DIR, fname), buf);
      const name = clip(`${base} (v${ver}).${ext}`, 200);
      const file = { url: `/uploads/${fname}`, name, size: buf.length, mime };
      if (post && (isMod(me) || m.uid === me.uid)) {
        file.rev = { of: rootId, prev: m.id, v: ver, kind: 'office' };
        const nm = {
          id: rid(), cid: null, type: 'file', ts: Date.now(), from: me.id, uid: me.uid, name: me.name, color: me.color, lang: me.lang,
          text: '', replyTo: m.id, mentions: [], translations: {}, reactions: {}, file,
        };
        if (m.dm) { nm.dm = m.dm; nm.toName = m.toName; }
        room.messages.push(nm);
        if (room.messages.length > 1000) room.messages.shift();
        saveRoom(room);
        emitFor(roomId, nm, 'chat', nm);
        return ack?.({ ok: true, posted: true, url: file.url, name });
      }
      ack?.({ ok: true, url: file.url, name });
    } catch (e) { console.log(`Lưu file sửa lỗi: ${String(e.message).slice(0, 200)}`); ack?.({ error: e.code || 'fail' }); }
  });

  socket.on('disconnect', (reason) => {
    for (const msgId of docJoined) io.to(docRoom(msgId)).emit('doc-viewers', { msgId, viewers: docViewers(msgId) });
    leaveWaiting();
    if (observing) { rt(observing).observers.delete(socket.id); observing = null; }
    if (socket.data.session) tokens.delete(socket.data.session);
    const d = socket.data.did && devices.get(socket.data.did);
    if (d) { d.sockets.delete(socket.id); if (!d.sockets.size) devices.delete(socket.data.did); }
    if (!me) return;
    const R = rt(roomId);
    R.sfu?.delete(socket.id);
    const mine = R.users.get(socket.id) === me;
    for (const msgId of annOpen) io.to(annRoom(msgId)).emit('ann-viewers', { msgId, viewers: viewers(msgId) });
    if (me.token && room.admitted[me.token] && ![...R.users.values()].some((u) => u.token === me.token)) {
      room.admitted[me.token].leftAt = Date.now(); saveRoom(room);
    }
    if (!mine) return; // đã có kết nối mới thay thế, hoặc phòng đã đóng
    // bị mời ra / cuộc họp đã kết thúc / bấm Rời phòng -> rời hẳn; còn lại là tạm mất kết nối -> giữ chỗ
    if (!leftOnPurpose && reason !== 'server namespace disconnect' && room.meeting && rooms.get(roomId) === room) {
      Object.assign(me, { away: true, awaySince: Date.now(), visible: false, inCall: false, mic: false, cam: false, screen: false, hand: false, sfu: 0 });
      io.to(roomId).emit('user-updated', strip(me));
      armAway(room, me); touchRoom(room);
      return;
    }
    R.users.delete(socket.id);
    io.to(roomId).emit('user-left', { id: socket.id });
    systemMsg(room, 'leave', me.name);
    touchRoom(room); if (me.did) pushMine(me.did);
    if (!R.users.size) scheduleEnd(room, leftOnPurpose ? 20e3 : MEETING_GRACE);
  });
});

(async () => {
  const mode = await db.init({ dataDir: DATA_DIR, historyDir: HISTORY_DIR, serverSecret: hmac('db') });
  // khóa API đã nhập ở trang quản trị (lưu mã hoá) -> nạp lại sau khi máy chủ khởi động lại
  const saved = db.get('keys') ? openKeys(db.get('keys')) : {};
  for (const [k, v] of Object.entries(saved)) if (KEY_NAMES.includes(k) && v) process.env[k] = v;
  if (Object.keys(saved).length) { reloadKeys(); tts.reload(); }
  console.log(`Lưu trữ quản trị: ${mode === 'supabase' ? 'Supabase (bền vững)' : 'ổ đĩa'}${Object.keys(saved).length ? ` · nạp ${Object.keys(saved).length} khóa đã lưu` : ''}`);
  // Cuộc họp còn dở từ lần chạy trước (máy chủ khởi động lại khi chưa ai rời phòng): chờ người vào lại, quá hạn thì kết thúc
  for (const r of rooms.values()) if (r.meeting) { scheduleEnd(r, MEETING_GRACE); armMeetingClock(r); }
  server.listen(PORT, onListen);
  if (keepChat()) {
    for (const k of db.keys('chat:')) if (!(Date.now() - db.get(k)?.ts < CHAT_KEEP)) db.set(k, null).catch(() => {});
    // cuộc họp dở dang mà không ai vào lại: dựng lại để vẫn kết thúc và lưu biên bản như bình thường
    setTimeout(async () => {
      await db.refresh(['room:', 'chat:']);
      for (const k of db.keys('chat:')) if (db.get(k)?.meeting) getRoom(k.slice(5));
    }, 120e3).unref();
  }
})();
// Render báo trước khi tắt máy chủ (cập nhật, ngủ): ghi nốt chat rồi mới thoát
let stopping = false;
process.on('SIGTERM', async () => {
  if (stopping) return; stopping = true;
  await Promise.race([
    Promise.allSettled([...rooms.values()].filter((r) => keepChat() && (chatTimers.has(r.id) || r.meeting)).map(flushChat)),
    new Promise((ok) => setTimeout(ok, 15e3)),
  ]);
  process.exit(0);
});
function onListen() {
  console.log(`PolyMeet: http://localhost:${PORT}`);
  console.log(`Dịch nhanh: ${providers.fast} · Dịch chất lượng: ${providers.quality} · Giọng đọc AI: ${tts.provider || 'giọng trình duyệt'}`);
  // dịch sẵn giao diện mọi ngôn ngữ chỉ khi có khóa dịch trả phí (không tiêu hạn mức miễn phí)
  if (providers.paid && process.env.I18N_PREWARM !== '0') setTimeout(prewarmI18n, 3000);
}
