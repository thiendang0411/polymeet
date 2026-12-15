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
function newRoom(id) {
  return {
    id, hostKeyHash: sha(hostKeyFor(id)), title: '', createdAt: Date.now(),
    settings: { lobby: true, locked: false, allowUnmute: true, allowShare: true, context: '' },
    admitted: {}, banned: [], messages: [], pins: [],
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
const publicRoom = (r) => ({ title: r.title, settings: r.settings, pins: r.pins });
const strip = (u) => { const { token, ...rest } = u; void token; return rest; };

function targetLangs(roomId, exclude) {
  const set = new Set();
  for (const u of rt(roomId).users.values()) if (u.lang !== exclude) set.add(u.lang);
  return [...set];
}
function emitLobby(roomId) {
  const list = [...rt(roomId).waiting.values()];
  for (const u of rt(roomId).users.values()) if (isMod(u)) io.to(u.id).emit('lobby', list);
}

io.on('connection', (socket) => {
  let roomId = null, me = null, room = null, waitingIn = null;
  const itr = new Map(); // dịch câu dở: lang -> { busy, next }

  socket.on('join', ({ room: id, name, lang, hostKey, guestToken } = {}, ack) => {
    if (typeof ack !== 'function') return;
    if (me) return ack({ error: 'already' });
    const r = getRoom(id);
    if (!r) return ack({ error: 'notfound' });
    const R = rt(id);
    name = clip(name, 40).trim() || 'Guest';
    lang = validLang(lang);

    let role = null, token = null;
    if (hostKey && sha(hostKey) === r.hostKeyHash) role = 'host';
    else if (guestToken && r.banned.includes(guestToken)) return ack({ error: 'banned' });
    else if (guestToken && r.admitted[guestToken]) { role = r.admitted[guestToken].role || 'guest'; token = guestToken; }

    if (!role) {
      if (r.settings.locked) return ack({ error: 'locked' });
      if (r.settings.lobby) {
        leaveWaiting();
        waitingIn = id;
        R.waiting.set(socket.id, { id: socket.id, name, lang, ts: Date.now() });
        emitLobby(id);
        return ack({ waiting: true, title: r.title });
      }
      role = 'guest';
    }
    if (role !== 'host' && !token) { token = rid(12); r.admitted[token] = { name, role }; saveRoom(r); }
    leaveWaiting();

    roomId = id; room = r;
    const session = rid(16);
    tokens.set(session, socket.id);
    socket.data.session = session;
    // uid ổn định qua các lần kết nối lại (để nhận ra tin nhắn cũ của chính mình, giữ nguyên màu)
    const uid = role === 'host' ? 'host' : sha(token).slice(0, 12);
    me = {
      id: socket.id, uid, name, lang, role, token,
      color: COLORS[parseInt(sha(uid).slice(0, 6), 16) % COLORS.length],
      mic: false, cam: false, hand: false, screen: false, inCall: false, joinedAt: Date.now(),
    };
    R.users.set(socket.id, me);
    socket.join(roomId);
    socket.to(roomId).emit('user-joined', strip(me));
    pushSystem('join', me.name);
    ack({
      self: strip(me), session, guestToken: token,
      users: [...R.users.values()].map(strip),
      messages: r.messages.slice(-300),
      room: publicRoom(r),
      lobby: isMod(me) ? [...R.waiting.values()] : [],
    });
  });

  socket.on('cancel-knock', () => leaveWaiting());
  function leaveWaiting() {
    if (!waitingIn) return;
    rt(waitingIn).waiting.delete(socket.id);
    emitLobby(waitingIn);
    waitingIn = null;
  }

  // ---------- Quyền chủ phòng / đồng chủ phòng ----------
  socket.on('mod', ({ action, target, value } = {}) => {
    if (!isMod(me)) return;
    const R = rt(roomId);
    const tu = R.users.get(target);
    const force = (id, patch) => io.to(id).emit('force', { ...patch, by: me.name });
    const finish = (id, ev) => { io.to(id).emit(ev, { by: me.name }); setTimeout(() => io.sockets.sockets.get(id)?.disconnect(true), 400); };
    const locked = !room.settings.allowUnmute;
    switch (action) {
      case 'admit': case 'deny': {
        const ids = target === '*' ? [...R.waiting.keys()] : [target];
        for (const wid of ids) {
          const w = R.waiting.get(wid); if (!w) continue;
          R.waiting.delete(wid);
          if (action === 'admit') {
            const t = rid(12); room.admitted[t] = { name: w.name, role: 'guest' }; saveRoom(room);
            io.to(wid).emit('admitted', { token: t });
          } else finish(wid, 'denied');
        }
        emitLobby(roomId);
        break;
      }
      case 'kick':
        if (!tu || tu.role === 'host' || tu.id === me.id) return;
        if (tu.role === 'cohost' && me.role !== 'host') return;
        if (tu.token) { room.banned.push(tu.token); delete room.admitted[tu.token]; saveRoom(room); }
        finish(tu.id, 'kicked');
        io.to(roomId).emit('note', { kind: 'kicked', name: tu.name, by: me.name });
        break;
      case 'mute':
        if (!tu) return;
        if (locked) R.hostMuted.add(tu.id);
        tu.mic = false; force(tu.id, { mic: false, locked });
        io.to(roomId).emit('user-updated', strip(tu));
        break;
      case 'unlockMic': R.hostMuted.delete(target); force(target, { micUnlocked: true }); break;
      case 'stopCam': if (tu) force(tu.id, { cam: false }); break;
      case 'stopScreen': if (tu) force(tu.id, { screen: false }); break;
      case 'lowerHand': if (tu) force(tu.id, { hand: false }); break;
      case 'lowerAll': for (const u of R.users.values()) if (u.hand) force(u.id, { hand: false }); break;
      case 'muteAll':
        for (const u of R.users.values()) {
          if (u.id === me.id || isMod(u) || !u.inCall) continue;
          if (locked) R.hostMuted.add(u.id);
          if (u.mic) { u.mic = false; io.to(roomId).emit('user-updated', strip(u)); }
          force(u.id, { mic: false, locked });
        }
        break;
      case 'cohost':
        if (!tu || tu.role === 'host' || me.role !== 'host') return;
        tu.role = value ? 'cohost' : 'guest';
        if (tu.token && room.admitted[tu.token]) { room.admitted[tu.token].role = tu.role; saveRoom(room); }
        io.to(roomId).emit('user-updated', strip(tu));
        if (value) io.to(tu.id).emit('lobby', [...R.waiting.values()]);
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
    for (const k of ['lobby', 'locked', 'allowUnmute', 'allowShare']) if (k in patch) s[k] = !!patch[k];
    if ('context' in patch) s.context = clip(patch.context, 3000);
    if ('title' in patch) room.title = clip(patch.title, 60).trim();
    const R = rt(roomId);
    if (s.allowUnmute) { for (const id of R.hostMuted) io.to(id).emit('force', { micUnlocked: true, by: me.name }); R.hostMuted.clear(); }
    if (!s.lobby) {
      for (const [wid, w] of [...R.waiting]) {
        R.waiting.delete(wid);
        const t = rid(12); room.admitted[t] = { name: w.name, role: 'guest' };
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
    if ('mic' in patch) me.mic = !!patch.mic && !R.hostMuted.has(me.id);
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

  // ---------- Chat ----------
  socket.on('chat', (msg = {}, ack) => {
    if (!me) return;
    const type = msg.type === 'file' ? 'file' : 'text';
    const m = {
      id: rid(), type, ts: Date.now(),
      from: me.id, uid: me.uid, name: me.name, color: me.color, lang: me.lang,
      text: clip(msg.text, 4000), replyTo: msg.replyTo ? clip(msg.replyTo, 20) : null,
      translations: {}, reactions: {},
    };
    if (type === 'file') {
      const f = msg.file || {};
      if (!/^\/uploads\/[\w.-]+$/.test(f.url || '')) return;
      m.file = { url: f.url, name: clip(f.name, 200), size: Number(f.size) || 0, mime: clip(f.mime, 100), voice: !!f.voice };
    }
    if (type === 'text' && !m.text.trim()) return;
    room.messages.push(m);
    if (room.messages.length > 1000) room.messages.shift();
    io.to(roomId).emit('chat', m);
    ack?.({ ok: true });
    if (m.text.trim()) {
      for (const to of targetLangs(roomId, m.lang)) {
        translate(m.text, m.lang, to, { mode: 'quality', context: room.settings.context })
          .then((tr) => { m.translations[to] = tr; saveRoom(room); io.to(roomId).emit('chat-translation', { id: m.id, lang: to, text: tr }); })
          .catch(() => io.to(roomId).emit('chat-translation', { id: m.id, lang: to, error: true }));
      }
    }
    saveRoom(room);
  });

  socket.on('react', ({ id, emoji } = {}) => {
    if (!me) return;
    const m = room.messages.find((x) => x.id === id);
    emoji = clip(emoji, 8);
    if (!m || !emoji) return;
    const l = (m.reactions[emoji] ||= []);
    const i = l.indexOf(me.name);
    if (i >= 0) l.splice(i, 1); else l.push(me.name);
    if (!l.length) delete m.reactions[emoji];
    saveRoom(room);
    io.to(roomId).emit('reactions', { id, reactions: m.reactions });
  });
  socket.on('pin', ({ id } = {}) => {
    if (!me || !room.messages.some((m) => m.id === id)) return;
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

  // ---------- Phụ đề: câu dở -> dịch nhanh; câu hoàn chỉnh -> dịch chất lượng có streaming ----------
  socket.on('caption', ({ seg, text, final, v } = {}) => {
    if (!me || !me.inCall) return;
    text = clip(text, 1000).trim();
    if (!text) return;
    const payload = { from: me.id, name: me.name, color: me.color, srcLang: me.lang, seg: clip(seg, 40), final: !!final, v: Number(v) || 0 };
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

  socket.on('typing', (on) => { if (me) socket.to(roomId).emit('typing', { id: me.id, name: me.name, on: !!on }); });
  socket.on('emoji', (e) => { if (me) io.to(roomId).emit('emoji', { from: me.id, name: me.name, emoji: clip(e, 8) }); });

  socket.on('disconnect', () => {
    leaveWaiting();
    if (socket.data.session) tokens.delete(socket.data.session);
    if (!me) return;
    const R = rt(roomId);
    R.users.delete(socket.id);
    R.hostMuted.delete(socket.id);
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
