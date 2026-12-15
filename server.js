const path = require('path');
const fs = require('fs');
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
const { translate, translateDict, providers, reloadKeys, LANG_NAMES } = require('./translator');
const tts = require('./tts');

const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = process.env.DATA_DIR ? path.join(DATA_DIR, 'uploads') : path.join(__dirname, 'uploads');
const ROOMS_DIR = path.join(DATA_DIR, 'rooms');
const I18N_DIR = path.join(DATA_DIR, 'i18n');
// bản dịch giao diện bằng Claude được lưu riêng, để khi thêm khóa Claude thì giao diện được dịch lại chuẩn hơn
const I18N_TAG = () => (providers.available.includes('claude') ? 'ai' : 'mt');
const MAX_FILE_MB = Number(process.env.MAX_FILE_MB || 50);
for (const d of [UPLOAD_DIR, ROOMS_DIR, I18N_DIR]) fs.mkdirSync(d, { recursive: true });

const app = express();
app.use(express.json({ limit: '64kb' }));
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });

const ROOM_RE = /^[a-z0-9-]{4,40}$/;
const rid = (n = 6) => crypto.randomBytes(n).toString('hex');
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const clip = (s, n) => String(s ?? '').slice(0, n);
const validLang = (l) => (LANG_NAMES[l] ? l : 'en');
const COLORS = ['#f97316', '#22c55e', '#38bdf8', '#a855f7', '#ec4899', '#14b8a6', '#eab308', '#ef4444', '#6366f1', '#06b6d4'];

// =================== Phòng (lưu xuống đĩa) ===================
const rooms = new Map();
const runtime = new Map(); // id -> { users, waiting, hostMuted }
const rt = (id) => { if (!runtime.has(id)) runtime.set(id, { users: new Map(), waiting: new Map(), hostMuted: new Set() }); return runtime.get(id); };

for (const f of fs.readdirSync(ROOMS_DIR)) {
  try { const r = JSON.parse(fs.readFileSync(path.join(ROOMS_DIR, f), 'utf8')); rooms.set(r.id, r); } catch { /* bỏ qua */ }
}
const saveTimers = new Map();
function saveRoom(r) {
  clearTimeout(saveTimers.get(r.id));
  saveTimers.set(r.id, setTimeout(() => fs.writeFile(path.join(ROOMS_DIR, `${r.id}.json`), JSON.stringify(r), () => {}), 800));
}
// Mã phòng tự ký (HMAC) để link mời vẫn dùng được kể cả khi máy chủ khởi động lại và mất dữ liệu
// (gói miễn phí): phòng được tạo lại từ chính mã phòng, chủ phòng vẫn giữ quyền nhờ khóa suy ra từ ROOM_SECRET.
const SECRET_FILE = path.join(DATA_DIR, 'room-secret');
const ROOM_SECRET = process.env.ROOM_SECRET || (() => {
  try { return fs.readFileSync(SECRET_FILE, 'utf8').trim(); } catch { const k = rid(32); fs.writeFileSync(SECRET_FILE, k, { mode: 0o600 }); return k; }
})();
const hmac = (s) => crypto.createHmac('sha256', ROOM_SECRET).update(s).digest('hex');
const SIGNED_RE = /^([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})$/;
const signedId = (id) => { const m = SIGNED_RE.exec(id); return !!m && hmac(`room:${m[1]}${m[2]}`).slice(0, 4) === m[3]; };
const hostKeyFor = (id) => hmac(`host:${id}`).slice(0, 32);
const DEFAULT_SETTINGS = { lobby: true, locked: false, allowUnmute: true, allowShare: true, allowChat: true, allowPrivate: true, allowAnnotate: true, context: '' };
function newRoom(id) {
  return {
    id, hostKeyHash: sha(hostKeyFor(id)), title: '', createdAt: Date.now(),
    settings: { ...DEFAULT_SETTINGS },
    admitted: {}, banned: [], messages: [], pins: [], annotations: {}, devices: {},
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
  if (!r && signedId(id)) { r = newRoom(id); rooms.set(id, r); saveRoom(r); }
  if (r) { r.settings = { ...DEFAULT_SETTINGS, ...r.settings }; r.annotations ||= {}; r.devices ||= {}; }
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
const tokens = new Map(); // phiên đăng nhập phòng -> socketId (bảo vệ upload & TTS)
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

app.get('/healthz', (_req, res) => res.type('text/plain').send('ok'));
app.get('/api/config', (_req, res) => res.json({ languages: LANG_NAMES, maxFileMb: MAX_FILE_MB, translate: providers, tts: tts.provider }));
app.post('/api/rooms', (_req, res) => res.json(createRoom()));
app.get('/api/rooms/:id', (req, res) => {
  const r = getRoom(req.params.id);
  if (!r) return res.status(404).json({ error: 'notfound' });
  res.json({ id: r.id, title: r.title });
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
function cachedDict(lang) {
  const bundled = path.join(__dirname, 'public', 'i18n', `${lang}.json`);
  if (fs.existsSync(bundled)) return JSON.parse(fs.readFileSync(bundled, 'utf8'));
  const cached = path.join(I18N_DIR, `${lang}.${I18N_TAG()}.json`);
  if (!fs.existsSync(cached)) return null;
  const dict = JSON.parse(fs.readFileSync(cached, 'utf8'));
  return Object.keys(EN_DICT()).every((k) => k in dict) ? dict : null;
}
function buildDict(lang) {
  if (!i18nJobs.has(lang)) {
    const en = EN_DICT();
    i18nJobs.set(lang, translateDict(en, lang)
      .then((d) => {
        // chỉ lưu khi phần lớn đã được dịch (tránh lưu bản toàn tiếng Anh khi dịch vụ dịch hết hạn mức)
        const changed = Object.keys(en).filter((k) => d[k] !== en[k]).length;
        if (changed > Object.keys(en).length * 0.6) fs.writeFileSync(path.join(I18N_DIR, `${lang}.${I18N_TAG()}.json`), JSON.stringify(d));
        return d;
      })
      .finally(() => i18nJobs.delete(lang)));
  }
  return i18nJobs.get(lang);
}
app.get('/api/i18n/:lang', async (req, res) => {
  const lang = req.params.lang;
  if (!LANG_NAMES[lang]) return res.status(404).end();
  const dict = cachedDict(lang);
  if (dict) return res.json(dict);
  try { res.json(await buildDict(lang)); } catch { res.json(EN_DICT()); }
});
async function prewarmI18n() {
  for (const lang of Object.keys(LANG_NAMES)) {
    if (cachedDict(lang)) continue;
    try { await buildDict(lang); console.log(`Giao diện ${lang}: sẵn sàng`); } catch { /* thử lại khi có người cần */ }
  }
}

// ================= Trang quản trị khóa API (/admin) =================
// Chỉ mở được từ chính máy chạy server: kết nối loopback, không qua tunnel/proxy, đúng Host và Origin.
const KEY_NAMES = ['GOOGLE_TRANSLATE_API_KEY', 'ANTHROPIC_API_KEY', 'ELEVENLABS_API_KEY', 'OPENAI_API_KEY', 'DEEPL_API_KEY'];
const LOCAL_HOSTS = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`, `[::1]:${PORT}`]);
function localOnly(req, res, next) {
  const ip = req.socket.remoteAddress || '';
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(ip);
  const proxied = ['cf-connecting-ip', 'cf-ray', 'x-forwarded-for', 'x-forwarded-host', 'forwarded', 'x-real-ip'].some((hd) => req.headers[hd]);
  const hostOk = LOCAL_HOSTS.has(String(req.headers.host || '').toLowerCase());
  const origin = req.headers.origin;
  const originOk = !origin || [...LOCAL_HOSTS].some((x) => origin === `http://${x}`);
  if (loopback && !proxied && hostOk && originOk) return next();
  // Trên máy chủ: đặt ADMIN_PASSWORD để mở /admin từ xa (trình duyệt hỏi mật khẩu, tên đăng nhập tùy ý)
  const pass = process.env.ADMIN_PASSWORD || '';
  if (pass.length >= 8) {
    const m = String(req.headers.authorization || '').match(/^Basic (.+)$/);
    const given = m ? Buffer.from(m[1], 'base64').toString('utf8').split(':').slice(1).join(':') : '';
    const a = crypto.createHash('sha256').update(given).digest(), b = crypto.createHash('sha256').update(pass).digest();
    const sameOrigin = !origin || origin === `https://${req.headers.host}` || origin === `http://${req.headers.host}`;
    if (crypto.timingSafeEqual(a, b) && sameOrigin) return next();
    if (!sameOrigin) return res.status(403).end();
    res.set('WWW-Authenticate', 'Basic realm="PolyMeet admin", charset="UTF-8"');
    return res.status(401).type('text/plain; charset=utf-8').send('Cần mật khẩu quản trị (ADMIN_PASSWORD).');
  }
  res.status(403).type('text/plain; charset=utf-8').send('Trang này chỉ mở được trên máy đang chạy server: http://localhost:' + PORT + '/admin');
}
const keyHint = (v) => (v ? `••••${v.slice(-4)}` : '');
function keyStatus() {
  return {
    keys: Object.fromEntries(KEY_NAMES.map((k) => [k, { set: !!process.env[k], hint: keyHint(process.env[k] || '') }])),
    translate: providers, tts: tts.provider,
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
app.get('/admin', localOnly, (_req, res) => res.sendFile(path.join(__dirname, 'admin', 'index.html')));
app.get('/api/admin/keys', localOnly, (_req, res) => res.json(keyStatus()));
app.post('/api/admin/keys', localOnly, (req, res) => {
  const { set = {}, clear = [] } = req.body || {};
  const updates = {};
  for (const [k, v] of Object.entries(set)) {
    const val = String(v || '').trim();
    if (!KEY_NAMES.includes(k) || !val) continue;
    if (val.length > 400 || /[\s"'`]/.test(val)) return res.status(400).json({ error: `Khóa ${k} không hợp lệ (có khoảng trắng hoặc ký tự lạ)` });
    updates[k] = val;
  }
  for (const k of clear) if (KEY_NAMES.includes(k)) updates[k] = '';
  writeEnv(updates);
  for (const [k, v] of Object.entries(updates)) process.env[k] = v;
  reloadKeys(); tts.reload();
  console.log(`Đã cập nhật khóa: ${Object.keys(updates).join(', ') || '(không đổi)'} · dịch nhanh ${providers.fast} · chuẩn ${providers.quality} · giọng ${tts.provider || 'trình duyệt'}`);
  if (providers.paid) setTimeout(prewarmI18n, 1000);
  res.json(keyStatus());
});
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

app.use(express.static(path.join(__dirname, 'public')));
app.get('/r/:id', (req, res) => {
  if (!ROOM_RE.test(req.params.id)) return res.redirect('/');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// =================== Realtime ===================
const isMod = (u) => u && (u.role === 'host' || u.role === 'cohost');
const publicRoom = (r) => ({ title: r.title, settings: r.settings, pins: r.pins, spotlight: r.spotlight || null });
const strip = (u) => { const { token, did, ...rest } = u; void token; void did; return rest; };
const DID_RE = /^[a-f0-9]{24}$/;
const REJOIN_GRACE = 90e3; // tải lại trang / rớt mạng trong 90 giây: vào lại ngay; lâu hơn hoặc bấm Rời phòng: phải được duyệt
const ANN_TOOLS = new Set(['pen', 'hl', 'line', 'arrow', 'rect', 'ellipse', 'text', 'pin']);

// thiết bị đang mở PolyMeet (để mời sang cuộc họp khác ngay cả khi đang ở phòng khác)
const devices = new Map(); // did -> { name, sockets:Set }
const online = (did) => !!devices.get(did)?.sockets.size;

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
  });

  socket.on('join', ({ room: id, name, lang, hostKey, guestToken, voice } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (me) return ack({ error: 'already' });
    const r = getRoom(id);
    if (!r) return ack({ error: 'notfound' });
    const R = rt(id);
    name = clip(name, 40).trim() || 'Guest';
    lang = validLang(lang);
    const did = socket.data.did || null;
    if (did) { const d = devices.get(did); if (d) d.name = name; }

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
      if (r.settings.lobby || rejoin) {
        leaveWaiting();
        waitingIn = id;
        R.waiting.set(socket.id, { id: socket.id, name, lang, ts: Date.now(), rejoin, token: rejoin ? guestToken : null, did });
        emitLobby(id);
        const modsOnline = [...R.users.values()].some(isMod);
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
    const session = rid(16);
    tokens.set(session, socket.id);
    socket.data.session = session;
    // uid ổn định qua các lần kết nối lại (để nhận ra tin nhắn cũ của chính mình, giữ nguyên màu)
    const uid = role === 'host' ? 'host' : sha(token).slice(0, 12);
    me = {
      id: socket.id, uid, did, name, lang, role, token, voice: voice === 'm' ? 'm' : 'f',
      color: COLORS[parseInt(sha(uid).slice(0, 6), 16) % COLORS.length],
      mic: false, cam: false, hand: false, screen: false, inCall: false, micLocked: R.hostMuted.has(uid), joinedAt: Date.now(),
    };
    R.users.set(socket.id, me);
    socket.join(roomId);
    socket.to(roomId).emit('user-joined', strip(me));
    pushSystem('join', me.name);
    const msgs = r.messages.filter((m) => canSee(m, me)).slice(-300);
    const ann = {};
    for (const m of msgs) if (r.annotations[m.id]?.length) ann[m.id] = r.annotations[m.id];
    ack({
      self: strip(me), session, guestToken: token,
      users: [...R.users.values()].map(strip),
      messages: msgs, annotations: ann,
      room: publicRoom(r),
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
  socket.on('leave-room', () => {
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
  socket.on('mod', ({ action, target, value } = {}) => {
    if (!isMod(me)) return;
    const R = rt(roomId);
    const tu = R.users.get(target);
    const force = (id, patch) => io.to(id).emit('force', { ...patch, by: me.name });
    const finish = (id, ev) => { io.to(id).emit(ev, { by: me.name }); setTimeout(() => io.sockets.sockets.get(id)?.disconnect(true), 400); };
    const protectedFrom = (u) => !u || u.role === 'host' || (u.role === 'cohost' && me.role !== 'host');
    const setLock = (u, lock) => { u.micLocked = lock; if (lock) R.hostMuted.add(u.uid); else R.hostMuted.delete(u.uid); };
    switch (action) {
      case 'admit': case 'deny': {
        const ids = target === '*' ? [...R.waiting.keys()] : [target];
        for (const wid of ids) {
          const w = R.waiting.get(wid); if (!w) continue;
          R.waiting.delete(wid);
          if (action === 'admit') {
            const t = w.token && room.admitted[w.token] ? w.token : rid(12);
            room.admitted[t] = { role: 'guest', ...room.admitted[t], name: w.name, did: w.did, left: false, leftAt: null };
            saveRoom(room);
            io.to(wid).emit('admitted', { token: t });
          } else finish(wid, 'denied');
        }
        emitLobby(roomId);
        break;
      }
      case 'kick':
        if (protectedFrom(tu) || tu.id === me.id) return;
        if (tu.token) { room.banned.push(tu.token); delete room.admitted[tu.token]; saveRoom(room); }
        finish(tu.id, 'kicked');
        io.to(roomId).emit('note', { kind: 'kicked', name: tu.name, by: me.name });
        break;
      case 'mute': { // value = true: khoá mic, người đó không tự bật lại được
        if (!tu || protectedFrom(tu) && tu.id !== me.id) return;
        const lock = !!value || !room.settings.allowUnmute;
        if (lock) setLock(tu, true);
        tu.mic = false; force(tu.id, { mic: false, locked: lock });
        io.to(roomId).emit('user-updated', strip(tu));
        break;
      }
      case 'unlockMic': if (tu) { setLock(tu, false); force(tu.id, { micUnlocked: true }); io.to(roomId).emit('user-updated', strip(tu)); } break;
      case 'askUnmute': if (tu && tu.inCall && !tu.mic) { setLock(tu, false); force(tu.id, { askUnmute: true }); io.to(roomId).emit('user-updated', strip(tu)); } break;
      case 'stopCam': if (tu) force(tu.id, { cam: false }); break;
      case 'stopScreen': if (tu) force(tu.id, { screen: false }); break;
      case 'lowerHand': if (tu) force(tu.id, { hand: false }); break;
      case 'lowerAll': for (const u of R.users.values()) if (u.hand) force(u.id, { hand: false }); break;
      case 'removeFromCall': if (tu && !protectedFrom(tu) && tu.inCall) force(tu.id, { leaveCall: true }); break;
      case 'muteAll':
        for (const u of R.users.values()) {
          if (u.id === me.id || isMod(u) || !u.inCall) continue;
          const lock = !!value || !room.settings.allowUnmute;
          if (lock) setLock(u, true);
          u.mic = false; io.to(roomId).emit('user-updated', strip(u));
          force(u.id, { mic: false, locked: lock });
        }
        break;
      case 'spotlight': // ghim người nói cho mọi người
        room.spotlight = tu ? tu.uid : null; saveRoom(room);
        io.to(roomId).emit('room', { ...publicRoom(room), by: me.name, changed: ['spotlight'] });
        break;
      case 'cohost':
        if (!tu || tu.role === 'host' || me.role !== 'host') return;
        tu.role = value ? 'cohost' : 'guest';
        if (tu.token && room.admitted[tu.token]) { room.admitted[tu.token].role = tu.role; saveRoom(room); }
        io.to(roomId).emit('user-updated', strip(tu));
        if (value) io.to(tu.id).emit('lobby', [...R.waiting.values()].map(({ id: wid, name, lang, ts, rejoin }) => ({ id: wid, name, lang, ts, rejoin })));
        break;
      case 'endCall':
        for (const u of R.users.values()) if (u.inCall) force(u.id, { leaveCall: true });
        break;
      default:
    }
  });

  socket.on('room-settings', (patch = {}) => {
    if (!isMod(me)) return;
    const s = room.settings;
    for (const k of ['lobby', 'locked', 'allowUnmute', 'allowShare', 'allowChat', 'allowPrivate', 'allowAnnotate']) if (k in patch) s[k] = !!patch[k];
    if ('context' in patch) s.context = clip(patch.context, 3000);
    if ('title' in patch) room.title = clip(patch.title, 60).trim();
    const R = rt(roomId);
    if ('allowUnmute' in patch && s.allowUnmute) {
      for (const u of R.users.values()) if (u.micLocked) { u.micLocked = false; io.to(u.id).emit('force', { micUnlocked: true, by: me.name }); io.to(roomId).emit('user-updated', strip(u)); }
      R.hostMuted.clear();
    }
    if (!s.lobby) {
      for (const [wid, w] of [...R.waiting]) {
        if (w.rejoin) continue; // người đã rời phòng vẫn phải được duyệt
        R.waiting.delete(wid);
        const t = rid(12); room.admitted[t] = { name: w.name, role: 'guest', did: w.did };
        io.to(wid).emit('admitted', { token: t });
      }
    }
    if (!s.allowShare) for (const u of R.users.values()) if (u.screen && !isMod(u)) io.to(u.id).emit('force', { screen: false, by: me.name });
    saveRoom(room);
    emitLobby(roomId);
    io.to(roomId).emit('room', { ...publicRoom(room), by: me.name, changed: Object.keys(patch) });
  });

  socket.on('update-me', (patch = {}) => {
    if (!me) return;
    const R = rt(roomId);
    if ('lang' in patch) me.lang = validLang(patch.lang);
    if ('voice' in patch) me.voice = patch.voice === 'm' ? 'm' : 'f';
    if ('mic' in patch) me.mic = !!patch.mic && !R.hostMuted.has(me.uid);
    if ('cam' in patch) me.cam = !!patch.cam;
    if ('hand' in patch) me.hand = !!patch.hand;
    if ('inCall' in patch) me.inCall = !!patch.inCall;
    if ('screen' in patch) {
      const want = !!patch.screen && (room.settings.allowShare || isMod(me));
      if (want) for (const u of R.users.values()) if (u.screen && u.id !== me.id) io.to(u.id).emit('force', { screen: false, by: me.name, replaced: true });
      me.screen = want;
    }
    if (!me.inCall) Object.assign(me, { mic: false, cam: false, screen: false, hand: false });
    io.to(roomId).emit('user-updated', strip(me));
  });

  socket.on('signal', ({ to, data } = {}) => {
    if (!me || !to || !rt(roomId).users.has(to)) return;
    io.to(to).emit('signal', { from: socket.id, data });
  });

  // ---------- Chat (nhóm + nhắn riêng) ----------
  socket.on('chat', (msg = {}, ack) => {
    if (!me) return;
    const R = rt(roomId);
    const type = msg.type === 'file' ? 'file' : 'text';
    let dm = null, toName = null;
    if (msg.to) {
      const peer = [...R.users.values()].find((u) => u.uid === msg.to);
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
    if (m.text.trim()) translateMsg(m);
    saveRoom(room);
  });
  // Dịch nhanh trước (hiện ngay), rồi thay bằng bản dịch chất lượng cao khi có
  function translateMsg(m) {
    const ctx = room.settings.context;
    const twoStep = providers.fast !== providers.quality;
    for (const to of targetLangs(roomId, m.lang, m.dm)) {
      let qDone = false;
      if (twoStep) {
        translate(m.text, m.lang, to, { mode: 'fast', context: ctx })
          .then((tr) => { if (qDone) return; m.translations[to] = tr; emitFor(roomId, m, 'chat-translation', { id: m.id, lang: to, text: tr, draft: true }); })
          .catch(() => {});
      }
      translate(m.text, m.lang, to, { mode: 'quality', context: ctx })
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
  socket.on('translate', async ({ text, from, to } = {}, ack) => {
    if (!me) return;
    try { ack?.({ text: await translate(clip(text, 4000), validLang(from), validLang(to), { mode: 'quality', context: room.settings.context }) }); }
    catch (e) { ack?.({ error: e.message }); }
  });

  // ---------- Chú thích trực tiếp lên ảnh (realtime) ----------
  const annMsg = (msgId) => {
    const m = me && room.messages.find((x) => x.id === msgId);
    return m && !m.deleted && m.type === 'file' && /^image\//.test(m.file?.mime || '') && canSee(m, me) ? m : null;
  };
  const annRoom = (msgId) => `ann:${roomId}:${msgId}`;
  const viewers = (msgId) => [...(io.sockets.adapter.rooms.get(annRoom(msgId)) || [])].map((sid) => rt(roomId).users.get(sid)).filter(Boolean).map((u) => ({ id: u.id, name: u.name, color: u.color }));
  socket.on('ann-open', ({ msgId } = {}, ack) => {
    const m = annMsg(msgId); if (!m) return ack?.({ error: 'notfound' });
    socket.join(annRoom(msgId)); annOpen.add(msgId);
    ack?.({ shapes: room.annotations[msgId] || [] });
    io.to(annRoom(msgId)).emit('ann-viewers', { msgId, viewers: viewers(msgId) });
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
    if (s.tool === 'text' || s.tool === 'pin') {
      s.text = clip(shape.text, 500).trim(); s.lang = me.lang; s.translations = {};
      if (!s.text) return ack?.({ error: 'empty' });
      if (s.tool === 'pin') s.n = list.filter((x) => x.tool === 'pin').reduce((a, x) => Math.max(a, x.n || 0), 0) + 1;
    }
    list.push(s); saveRoom(room);
    emitFor(roomId, m, 'ann-added', { msgId, shape: s });
    ack?.({ ok: true, id: s.id });
    if (s.text) {
      for (const to of targetLangs(roomId, s.lang, m.dm)) {
        translate(s.text, s.lang, to, { mode: 'quality', context: room.settings.context })
          .then((tr) => { s.translations[to] = tr; saveRoom(room); emitFor(roomId, m, 'ann-tr', { msgId, id: s.id, lang: to, text: tr }); })
          .catch(() => {});
      }
    }
  });
  socket.on('ann-del', ({ msgId, id } = {}) => {
    const m = annMsg(msgId); if (!m) return;
    const list = room.annotations[msgId] || [];
    const i = list.findIndex((x) => x.id === id);
    if (i < 0 || (list[i].uid !== me.uid && !isMod(me) && m.uid !== me.uid)) return;
    list.splice(i, 1); saveRoom(room);
    emitFor(roomId, m, 'ann-deleted', { msgId, id });
  });
  socket.on('ann-clear', ({ msgId } = {}) => {
    const m = annMsg(msgId); if (!m || (!isMod(me) && m.uid !== me.uid)) return;
    delete room.annotations[msgId]; saveRoom(room);
    emitFor(roomId, m, 'ann-cleared', { msgId, by: me.name });
  });
  // nét đang vẽ dở, con trỏ, bút laser: gửi ngay cho người cùng xem, không lưu
  socket.on('ann-live', ({ msgId, kind, data } = {}) => {
    if (!annOpen.has(msgId) || !['cursor', 'laser', 'draft', 'end'].includes(kind)) return;
    const d = data && typeof data === 'object' ? data : {};
    const safe = { x: num(d.x, -1e5, 1e5), y: num(d.y, -1e5, 1e5) };
    if (kind === 'draft') Object.assign(safe, { tool: ANN_TOOLS.has(d.tool) ? d.tool : 'pen', color: /^#[0-9a-f]{6}$/i.test(d.color) ? d.color : '#ff3b30', w: num(d.w, 0.5, 400), pts: Array.isArray(d.pts) ? d.pts.slice(0, 4000).map((v) => num(v, -1e5, 1e5)) : [] });
    socket.to(annRoom(msgId)).volatile.emit('ann-live', { msgId, from: me.id, name: me.name, color: me.color, kind, data: safe });
  });

  // ---------- Phụ đề: câu dở -> dịch nhanh; câu hoàn chỉnh -> dịch chất lượng có streaming ----------
  socket.on('caption', ({ seg, text, final, v } = {}) => {
    if (!me || !me.inCall) return;
    text = clip(text, 1000).trim();
    if (!text) return;
    const payload = { from: me.id, name: me.name, color: me.color, srcLang: me.lang, voice: me.voice, seg: clip(seg, 40), final: !!final, v: Number(v) || 0 };
    io.to(roomId).emit('caption', { ...payload, text });
    const ctx = room.settings.context;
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

  socket.on('disconnect', () => {
    leaveWaiting();
    if (socket.data.session) tokens.delete(socket.data.session);
    const d = socket.data.did && devices.get(socket.data.did);
    if (d) { d.sockets.delete(socket.id); if (!d.sockets.size) devices.delete(socket.data.did); }
    if (!me) return;
    const R = rt(roomId);
    R.users.delete(socket.id);
    for (const msgId of annOpen) io.to(annRoom(msgId)).emit('ann-viewers', { msgId, viewers: viewers(msgId) });
    if (me.token && room.admitted[me.token] && ![...R.users.values()].some((u) => u.token === me.token)) {
      room.admitted[me.token].leftAt = Date.now(); saveRoom(room);
    }
    socket.to(roomId).emit('user-left', { id: socket.id });
    pushSystem('leave', me.name);
  });

  function pushSystem(kind, who) {
    const m = { id: rid(), type: 'system', kind, name: who, ts: Date.now() };
    room.messages.push(m);
    if (room.messages.length > 1000) room.messages.shift();
    saveRoom(room);
    io.to(roomId).emit('chat', m);
  }
});

server.listen(PORT, () => {
  console.log(`PolyMeet: http://localhost:${PORT}`);
  console.log(`Dịch nhanh: ${providers.fast} · Dịch chất lượng: ${providers.quality} · Giọng đọc AI: ${tts.provider || 'giọng trình duyệt'}`);
  // dịch sẵn giao diện mọi ngôn ngữ chỉ khi có khóa dịch trả phí (không tiêu hạn mức miễn phí)
  if (providers.paid && process.env.I18N_PREWARM !== '0') setTimeout(prewarmI18n, 3000);
});
