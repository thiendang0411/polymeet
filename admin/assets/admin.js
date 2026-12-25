'use strict';
/* PolyMeet · Trang quản trị (một trang, điều hướng bằng #/...) */

// ================= Tiện ích =================
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const fmtTime = (ts) => (ts ? new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '—');
const fmtDT = (ts) => (ts ? new Date(ts).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const ago = (ts) => {
  if (!ts) return '—';
  const s = Math.max(0, (Date.now() - ts) / 1000);
  if (s < 60) return 'vừa xong';
  if (s < 3600) return `${Math.floor(s / 60)} phút trước`;
  if (s < 86400) return `${Math.floor(s / 3600)} giờ trước`;
  return `${Math.floor(s / 86400)} ngày trước`;
};
const dur = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`; };
const clockStr = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}:${pad(m)}:${pad(s % 60)}` : `${m}:${pad(s % 60)}`; };
const LN = (() => {
  try { const d = new Intl.DisplayNames(['vi'], { type: 'language' }); return (c) => { try { const n = d.of(c); return n ? n[0].toUpperCase() + n.slice(1) : c; } catch { return c; } }; }
  catch { return (c) => c; }
})();
const ROLE = { host: 'Chủ phòng', cohost: 'Đồng chủ phòng', guest: 'Khách' };
const PROV = { gfree: 'Google (miễn phí)', mymemory: 'MyMemory (miễn phí)', google: 'Google Cloud', deepl: 'DeepL', claude: 'Claude', elevenlabs: 'ElevenLabs', openai: 'OpenAI', gmail: 'Gmail của bạn', brevo: 'Brevo', resend: 'Resend', smtp: 'SMTP' };
const roomName = (r) => r.title || `Phòng ${r.id}`;
const initials = (n) => String(n || '?').trim().split(/\s+/).slice(-1)[0].slice(0, 1).toUpperCase();
const UI = { busy: 0 };

async function api(path, body) {
  const r = await fetch(path, body !== undefined ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  if (r.status === 401) { location.href = '/admin/login?next=/admin'; throw new Error('Phiên đăng nhập đã hết, hãy đăng nhập lại'); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 403 && j.error === 'mustChange') { location.href = '/admin/login?change=1'; throw new Error('Cần đổi mật khẩu trước'); }
  if (!r.ok) throw new Error(j.error || `Lỗi máy chủ (${r.status})`);
  return j;
}
function toast(msg, kind = '') {
  const t = document.createElement('div');
  t.className = `toast ${kind}`; t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 6000 : 3200);
}
/** Chạy một thao tác, báo kết quả */
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(r) : okMsg, 'ok'); return r; }
  catch (e) { toast(e.message, 'bad'); return null; }
}

// ---------- Hộp thoại ----------
function modal(html, onMount) {
  return new Promise((resolve) => {
    UI.busy++;
    const m = $('#modal');
    $('#modalBody').innerHTML = html;
    m.hidden = false;
    const close = (v) => { m.hidden = true; $('#modalBody').innerHTML = ''; UI.busy--; document.removeEventListener('keydown', onKey); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    m.onclick = (e) => { if (e.target === m) close(null); };
    onMount($('#modalBody'), close);
  });
}
function confirmBox({ title, text = '', ok = 'Xác nhận', danger = false }) {
  return modal(`<h3>${esc(title)}</h3><p>${esc(text)}</p>
    <div class="modal-acts"><button class="btn" data-x>Hủy</button><button class="btn ${danger ? 'danger solid' : 'primary'}" data-ok>${esc(ok)}</button></div>`,
  (b, close) => { $('[data-x]', b).onclick = () => close(false); $('[data-ok]', b).onclick = () => close(true); $('[data-ok]', b).focus(); });
}
function formBox({ title, text = '', fields, ok = 'Lưu' }) {
  const inputs = fields.map((f) => `<label class="field"><span>${esc(f.label)}</span>${f.rows
    ? `<textarea name="${f.name}" rows="${f.rows}" placeholder="${esc(f.placeholder || '')}" maxlength="${f.max || 500}">${esc(f.value || '')}</textarea>`
    : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" placeholder="${esc(f.placeholder || '')}" ${f.min != null ? `min="${f.min}"` : ''} ${f.max ? `maxlength="${f.max}"` : ''}>`}
    ${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`).join('');
  return modal(`<form><h3>${esc(title)}</h3>${text ? `<p>${esc(text)}</p>` : ''}${inputs}
    <div class="modal-acts"><button class="btn" type="button" data-x>Hủy</button><button class="btn primary" type="submit">${esc(ok)}</button></div></form>`,
  (b, close) => {
    const f = $('form', b);
    $('[data-x]', b).onclick = () => close(null);
    f.onsubmit = (e) => { e.preventDefault(); close(Object.fromEntries(new FormData(f))); };
    $('input,textarea', f)?.focus();
  });
}

// ---------- Menu thao tác (nút "Thao tác ▾") ----------
let openMenu = null;
function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; UI.busy--; } }
function showMenu(anchor, items, onPick) {
  closeMenu();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map((it) => (it === '-' ? '<hr>' : `<button type="button" data-k="${esc(it[0])}" class="${it[2] || ''}">${esc(it[1])}</button>`)).join('');
  document.body.append(m);
  const r = anchor.getBoundingClientRect(), mh = m.offsetHeight, mw = m.offsetWidth;
  const left = Math.max(8, Math.min(r.right - mw, innerWidth - mw - 8));
  const top = r.bottom + 4 + mh > innerHeight - 8 && r.top - 4 - mh > 8 ? r.top - 4 - mh : Math.min(r.bottom + 4, innerHeight - mh - 8);
  m.style.left = left + 'px'; m.style.top = Math.max(8, top) + 'px';
  openMenu = m; UI.busy++;
  m.onclick = (e) => { const b = e.target.closest('button[data-k]'); if (!b) return; e.stopPropagation(); closeMenu(); onPick(b.dataset.k); };
}
document.addEventListener('click', (e) => { if (openMenu && !e.target.closest('.menu') && !e.target.closest('[data-menu]')) closeMenu(); });
addEventListener('scroll', (e) => { if (openMenu && !openMenu.contains(e.target)) closeMenu(); }, true);
addEventListener('resize', closeMenu);

// ---------- Tự cập nhật ----------
const setLive = (on) => $('#liveDot').classList.toggle('on', on);
function poll(fn, ms) {
  let stop = false, t;
  const tick = async (forced) => {
    if (stop) return;
    if (forced || (!document.hidden && !UI.busy)) {
      try { await fn(); setLive(true); } catch (e) { setLive(false); if (forced) toast(e.message, 'bad'); }
    }
    clearTimeout(t);
    if (!stop) t = setTimeout(tick, ms);
  };
  tick(true);
  const ctl = () => { stop = true; clearTimeout(t); };
  ctl.now = () => tick(true);
  return ctl;
}

// ================= Điều hướng =================
const ROUTES = {
  'tong-quan': ['Tổng quan', viewOverview],
  'cuoc-hop': ['Cuộc họp', viewRooms],
  phong: ['Chi tiết cuộc họp', viewRoom],
  'lich-su': ['Lịch sử họp', viewHistory],
  'thong-ke': ['Thống kê', viewStats],
  'thuat-ngu': ['Từ điển thuật ngữ', viewGlossary],
  'gioi-han': ['Chặn & giới hạn', viewLimits],
  'thong-bao': ['Email & thông báo', viewNotify],
  'khoa-api': ['Khóa API', viewKeys],
  'tai-khoan': ['Tài khoản', viewAccount],
};
let cleanup = null;
function route() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  const name = ROUTES[parts[0]] ? parts[0] : 'tong-quan';
  if (cleanup) { cleanup(); cleanup = null; }
  closeMenu();
  $$('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === (name === 'phong' ? 'cuoc-hop' : name)));
  $('#topTitle').textContent = ROUTES[name][0];
  document.title = `${ROUTES[name][0]} · Quản trị PolyMeet`;
  document.body.classList.remove('nav-open');
  const main = $('#main');
  main.innerHTML = '';
  window.scrollTo(0, 0);
  cleanup = ROUTES[name][1](main, parts.slice(1)) || null;
}
window.addEventListener('hashchange', route);
$('#menuBtn').onclick = () => document.body.classList.toggle('nav-open');
$('#scrim').onclick = () => document.body.classList.remove('nav-open');
$('#logout').onclick = async () => { await fetch('/api/admin/logout', { method: 'POST' }); location.href = '/admin/login'; };

function setNavLive(n) { const p = $('#navLive'); p.hidden = !n; p.textContent = n; }
setInterval(() => { if (!document.hidden) api('/api/admin/rooms').then((d) => setNavLive(d.totals.live)).catch(() => {}); }, 20000);

// ================= Tổng quan =================
function liveRows(rooms, now) {
  if (!rooms.length) return '<div class="empty">Hiện không có cuộc họp nào đang diễn ra.</div>';
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Phòng</th><th class="r">Người</th><th class="r">Chờ duyệt</th><th class="hide-sm">Bắt đầu</th><th>Còn lại</th><th class="hide-sm">Trạng thái</th></tr></thead><tbody>
  ${rooms.map((r) => `<tr class="click" data-go="#/phong/${encodeURIComponent(r.id)}">
    <td class="cell-title"><b>${esc(roomName(r))}</b><small class="mono">${esc(r.id)}</small></td>
    <td class="r num">${r.count}${r.inCall ? ` <small class="hint">(${r.inCall} gọi)</small>` : ''}</td>
    <td class="r num">${r.waiting ? `<span class="badge acc">${r.waiting}</span>` : '0'}</td>
    <td class="hide-sm">${fmtTime(r.startedAt)} <small class="hint">· ${dur(now - r.startedAt)}</small></td>
    <td class="num">${r.endsAt ? `<span class="badge ${r.endsAt - now < 5 * 60e3 ? 'bad' : 'info'}">${clockStr(r.endsAt - now)}</span>` : '<span class="hint">Không giới hạn</span>'}</td>
    <td class="hide-sm"><div class="badges">${statusBadges(r)}</div></td></tr>`).join('')}
  </tbody></table></div>`;
}
function statusBadges(r) {
  const b = [];
  if (r.live) b.push('<span class="badge ok dot">Đang họp</span>'); else b.push('<span class="badge">Trống</span>');
  if (r.live && !r.hostOnline) b.push('<span class="badge warn">Chủ phòng vắng</span>');
  if (r.locked) b.push('<span class="badge bad">Đã khóa</span>');
  if (r.lobby) b.push('<span class="badge">Phòng chờ</span>');
  return b.join('');
}
function bindRowLinks(el) { el.onclick = (e) => { const tr = e.target.closest('[data-go]'); if (tr && !e.target.closest('a,button')) location.hash = tr.dataset.go; }; }

function viewOverview(main) {
  main.innerHTML = `<div class="ph"><div><h1>Tổng quan</h1><p>Tình hình toàn hệ thống theo thời gian thực, tự cập nhật mỗi 5 giây.</p></div>
    <div class="acts"><button class="btn primary" id="newRoom">+ Tạo phòng họp</button></div></div>
  <div class="kpis" id="kpis"></div>
  <div class="grid3">
    <div class="card"><div class="card-h"><h2>Cuộc họp đang diễn ra</h2><div class="right"><a class="btn sm" href="#/cuoc-hop">Tất cả phòng</a></div></div><div id="liveTbl"></div></div>
    <div class="stack">
      <div class="card"><div class="card-h"><h2>Cần chú ý</h2></div><div class="card-b"><div class="alerts" id="alerts"></div></div></div>
      <div class="card"><div class="card-h"><h2>Hệ thống</h2></div><div class="card-b" id="sys"></div></div>
    </div>
  </div>`;
  $('#newRoom').onclick = createRoomFlow;
  bindRowLinks($('#liveTbl'));
  return poll(async () => {
    const d = await api('/api/admin/rooms');
    const t = d.totals, now = d.now, live = d.rooms.filter((r) => r.live);
    setNavLive(t.live);
    const k = (l, v, s, hot) => `<div class="card kpi ${hot ? 'hot' : ''}"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
    $('#kpis').innerHTML = k('Cuộc họp đang diễn ra', t.live, `trên tổng ${t.rooms} phòng`)
      + k('Người đang tham gia', t.people, 'trong các cuộc họp')
      + k('Đang chờ duyệt', t.waiting, t.waiting ? 'cần chủ phòng hoặc bạn duyệt' : 'không ai phải chờ', t.waiting > 0)
      + k('Sắp hết giờ', t.endingSoon, `trong ${d.system.warnMin} phút tới`, t.endingSoon > 0)
      + k('Cuộc họp hôm nay', t.today, 'kể từ 0 giờ')
      + k('Thiết bị trực tuyến', t.devices, 'đang mở PolyMeet');
    $('#liveTbl').innerHTML = liveRows(live, now);
    const al = [];
    for (const r of d.rooms.filter((x) => x.waiting)) al.push(`<div class="alert ${r.hostOnline ? '' : 'bad'}">⏳<div><a href="#/phong/${encodeURIComponent(r.id)}/cho">${esc(roomName(r))}</a>: ${r.waiting} người đang chờ duyệt${r.hostOnline ? '' : ' — chủ phòng không có mặt, bạn có thể duyệt thay'}.</div></div>`);
    for (const r of live.filter((x) => x.endsAt && x.endsAt - now < d.system.warnMin * 60e3)) al.push(`<div class="alert">⏰<div><a href="#/phong/${encodeURIComponent(r.id)}">${esc(roomName(r))}</a> sắp hết giờ (còn ${clockStr(r.endsAt - now)}). Gia hạn nếu cần.</div></div>`);
    if (!d.system.mail) al.push('<div class="alert"><div>Chưa cấu hình gửi email: bạn sẽ không nhận được thông báo và biên bản. <a href="#/thong-bao">Cấu hình ngay</a></div></div>');
    if (d.system.storage !== 'supabase') al.push('<div class="alert"><div>Đang lưu trên ổ đĩa tạm của máy chủ: cài đặt và lịch sử có thể mất khi máy chủ khởi động lại.</div></div>');
    $('#alerts').innerHTML = al.join('') || '<div class="alert ok">✓<div>Mọi thứ đang ổn định.</div></div>';
    const s = d.system;
    $('#sys').innerHTML = `<dl class="sys-list">
      <dt>Lưu trữ</dt><dd>${s.storage === 'supabase' ? '<span class="badge ok">Supabase · bền vững</span>' : '<span class="badge warn">Ổ đĩa tạm</span>'}</dd>
      <dt>Gửi email</dt><dd>${s.mail ? `<span class="badge ok">${esc(PROV[s.mail] || s.mail)}</span>` : '<span class="badge bad">Chưa cấu hình</span>'}</dd>
      <dt>Dịch nhanh</dt><dd>${esc(PROV[s.translate.fast] || s.translate.fast)}</dd>
      <dt>Dịch chuẩn</dt><dd>${esc(PROV[s.translate.quality] || s.translate.quality)}</dd>
      <dt>Giọng đọc AI</dt><dd>${s.tts ? esc(PROV[s.tts] || s.tts) : '<span class="hint">Giọng của trình duyệt</span>'}</dd>
      <dt>Biên bản AI</dt><dd>${s.minutes ? '<span class="badge ok">Đang bật</span>' : '<span class="badge">Chưa có khóa Claude</span>'}</dd></dl>`;
  }, 5000);
}
async function createRoomFlow() {
  const v = await formBox({ title: 'Tạo phòng họp mới', text: 'Phòng được tạo ngay. Bạn có thể vào phòng với quyền chủ phòng hoặc gửi link mời.', fields: [{ name: 'title', label: 'Tên phòng', placeholder: 'Ví dụ: Họp giao ban tuần', max: 60 }], ok: 'Tạo phòng' });
  if (!v) return;
  const r = await act(() => api('/api/admin/rooms/create', { title: v.title }), 'Đã tạo phòng');
  if (r) location.hash = `#/phong/${encodeURIComponent(r.id)}`;
}

// ================= Danh sách phòng =================
function viewRooms(main) {
  let filter = 'live', q = '', last = null;
  main.innerHTML = `<div class="ph"><div><h1>Cuộc họp</h1><p>Chọn một phòng để quản lý chi tiết: người tham gia, phòng chờ, trò chuyện, thời lượng và cài đặt.</p></div>
    <div class="acts"><button class="btn primary" id="newRoom">+ Tạo phòng họp</button></div></div>
  <div class="card"><div class="card-h"><div class="seg" id="seg"><button data-f="live" class="on">Đang họp</button><button data-f="wait">Có người chờ</button><button data-f="all">Tất cả phòng</button></div>
    <div class="right"><input class="in" id="q" placeholder="Tìm theo tên hoặc mã phòng" style="width:260px"></div></div>
    <div id="tbl"></div></div>`;
  $('#newRoom').onclick = createRoomFlow;
  const draw = () => {
    if (!last) return;
    const now = last.now;
    let list = last.rooms;
    if (filter === 'live') list = list.filter((r) => r.live);
    if (filter === 'wait') list = list.filter((r) => r.waiting);
    if (q) list = list.filter((r) => `${r.title} ${r.id}`.toLowerCase().includes(q));
    $('#tbl').innerHTML = list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Phòng</th><th>Trạng thái</th><th class="r">Người</th><th class="r">Chờ</th><th class="hide-sm">Bắt đầu / hoạt động</th><th>Còn lại</th><th></th></tr></thead><tbody>
      ${list.map((r) => `<tr class="click" data-go="#/phong/${encodeURIComponent(r.id)}">
        <td class="cell-title"><b>${esc(roomName(r))}</b><small class="mono">${esc(r.id)}</small></td>
        <td><div class="badges">${statusBadges(r)}</div></td>
        <td class="r num">${r.count}</td>
        <td class="r num">${r.waiting ? `<span class="badge acc">${r.waiting}</span>` : '0'}</td>
        <td class="hide-sm">${r.live ? `Bắt đầu ${fmtTime(r.startedAt)} · ${dur(now - r.startedAt)}` : `Hoạt động ${ago(r.lastActive)}`}</td>
        <td class="num">${r.live ? (r.endsAt ? clockStr(r.endsAt - now) : '<span class="hint">Không giới hạn</span>') : '—'}</td>
        <td class="r"><a class="btn sm" href="#/phong/${encodeURIComponent(r.id)}">Quản lý</a></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="empty">${filter === 'live' ? 'Không có cuộc họp nào đang diễn ra.' : filter === 'wait' ? 'Không có ai đang chờ duyệt.' : 'Chưa có phòng nào.'}</div>`;
  };
  $('#seg').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; $$('#seg button').forEach((x) => x.classList.toggle('on', x === b)); draw(); };
  $('#q').oninput = (e) => { q = e.target.value.trim().toLowerCase(); draw(); };
  bindRowLinks($('#tbl'));
  return poll(async () => { last = await api('/api/admin/rooms'); setNavLive(last.totals.live); draw(); }, 5000);
}

// ================= Chi tiết một phòng =================
const TABS = [['nguoi', 'Người tham gia'], ['cho', 'Phòng chờ'], ['chat', 'Trò chuyện'], ['loi-noi', 'Lời nói'], ['thanh-vien', 'Thành viên'], ['cai-dat', 'Cài đặt phòng']];
function viewRoom(main, [id, tab0]) {
  let d = null, tab = TABS.some((t) => t[0] === tab0) ? tab0 : 'nguoi', chatMode = 'all', settingsDrawn = false;
  const base = `/api/admin/room/${encodeURIComponent(id)}`;
  main.innerHTML = `<div class="crumbs"><a href="#/cuoc-hop">Cuộc họp</a> / <span id="crumb">${esc(id)}</span></div>
  <div class="card"><div class="rhead">
    <div><h1 id="rTitle">…</h1><div class="meta" id="rMeta"></div></div>
    <div class="acts">
      <button class="btn" data-a="copy">Sao chép link mời</button>
      <button class="btn dark" data-a="enter">Vào phòng</button>
      <button class="btn" data-a="announce">Gửi thông báo</button>
      <button class="btn" data-a="lock" id="bLock">Khóa phòng</button>
      <button class="btn danger" data-a="end" id="bEnd">Kết thúc cuộc họp</button>
      <span class="menu-anchor"><button class="btn" data-menu="more" aria-label="Thêm thao tác">⋯</button></span>
    </div></div></div>
  <div class="grid2" style="margin-top:16px">
    <div class="card"><div class="card-h"><h2>Thời lượng</h2><div class="right" id="limitBadge"></div></div><div class="card-b" id="clock"></div></div>
    <div class="card"><div class="card-h"><h2>Số liệu phiên họp</h2></div><div class="card-b"><div class="mini-stats" id="mstats"></div></div></div>
  </div>
  <div class="tabs" id="tabs"></div>
  <div class="card" id="tabBody"></div>`;

  // đồng hồ đếm từng giây (không cần chờ lần cập nhật kế tiếp)
  const ticker = setInterval(() => { if (d) drawClockNumbers(); }, 1000);

  const run = async (fn, ok) => { const r = await act(fn, ok); ctl.now(); return r; };
  const mod = (action, target = null, value = null, ok = 'Đã thực hiện') => run(() => api(`${base}/mod`, { action, target, value }), ok);
  const meeting = (action, body = {}, ok) => run(() => api(`/api/admin/meeting/${encodeURIComponent(id)}/${action}`, body), ok);
  const setRoom = (patch, ok = 'Đã cập nhật cài đặt phòng') => run(() => api(`${base}/settings`, patch), ok);

  function drawHead() {
    const s = d.summary;
    $('#rTitle').textContent = roomName(s);
    $('#crumb').textContent = roomName(s);
    $('#rMeta').innerHTML = `<span class="mono">${esc(s.id)}</span><div class="badges">${statusBadges(s)}</div><span>Tạo ${fmtDT(s.createdAt)}</span>`;
    $('#bLock').textContent = s.locked ? 'Mở khóa phòng' : 'Khóa phòng';
    $('#bEnd').disabled = !s.live;
  }
  function drawClockNumbers() {
    const m = d.meeting, now = Date.now();
    const el = $('#cBig'); if (!el || !m) return;
    if (m.endsAt) {
      const left = m.endsAt - now;
      el.textContent = clockStr(left);
      el.className = `big ${left < 60e3 ? 'bad' : left < 5 * 60e3 ? 'warn' : ''}`;
    } else el.textContent = clockStr(now - m.startedAt);
    const e2 = $('#cElapsed'); if (e2) e2.textContent = dur(now - m.startedAt);
  }
  function drawClock() {
    const m = d.meeting;
    $('#limitBadge').innerHTML = m ? (m.endsAt ? `<span class="badge info">Giới hạn ${m.limitMin} phút</span>` : '<span class="badge">Không giới hạn</span>') : '';
    if (!m) {
      $('#clock').innerHTML = `<div class="hint">Phòng đang trống. Cuộc họp tự bắt đầu khi có người vào và tự kết thúc sau khi mọi người rời đi.</div>
        <dl class="sys-list" style="margin-top:12px"><dt>Hoạt động gần nhất</dt><dd>${fmtDT(d.summary.lastActive)} (${ago(d.summary.lastActive)})</dd></dl>`;
      return;
    }
    $('#clock').innerHTML = `<div class="clock">
        <div><div class="hint">${m.endsAt ? 'Thời gian còn lại' : 'Đã họp được'}</div><div class="big" id="cBig"></div></div>
        <dl><dt>Bắt đầu</dt><dd>${fmtTime(m.startedAt)}</dd><dt>Đã họp</dt><dd id="cElapsed"></dd>
          <dt>Kết thúc lúc</dt><dd>${m.endsAt ? fmtTime(m.endsAt) : '—'}</dd></dl></div>
      <div class="row" style="margin-top:14px">
        <button class="btn sm" data-a="ext" data-v="15">+15 phút</button><button class="btn sm" data-a="ext" data-v="30">+30 phút</button><button class="btn sm" data-a="ext" data-v="60">+60 phút</button>
        <span class="hint" style="margin-left:6px">Đặt tổng thời lượng:</span>
        <input class="in" id="limitIn" type="number" min="0" max="600" value="${m.limitMin || 0}" style="max-width:90px;flex:0">
        <button class="btn sm" data-a="setLimit">Áp dụng</button></div>
      <div class="hint" style="margin-top:6px">0 = không giới hạn. Hết giờ, cuộc họp tự kết thúc nếu không được gia hạn; mọi người được báo trước.</div>`;
    drawClockNumbers();
  }
  function drawStats() {
    const s = d.summary, m = d.meeting;
    const c = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
    $('#mstats').innerHTML = c(s.count, 'Người trong phòng') + c(s.inCall, 'Trong cuộc gọi') + c(s.waiting, 'Đang chờ duyệt')
      + c(s.messages, 'Tin nhắn') + c(m ? m.speechCount : 0, 'Câu nói đã ghi') + c(m ? m.subscribers : 0, 'Đăng ký nhận biên bản');
  }
  function drawTabs() {
    const n = { nguoi: d.users.length, cho: d.waiting.length, chat: d.messages.filter((x) => x.type !== 'system').length, 'loi-noi': d.meeting?.speechCount || 0, 'thanh-vien': d.members.length };
    $('#tabs').innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}${k in n ? `<span class="c ${k === 'cho' && n[k] ? 'hot' : ''}">${n[k]}</span>` : ''}</button>`).join('');
  }
  function drawTab() {
    const b = $('#tabBody');
    if (tab === 'nguoi') b.innerHTML = tabPeople();
    else if (tab === 'cho') b.innerHTML = tabWaiting();
    else if (tab === 'chat') {
      const log = $('.log', b), atEnd = !log || log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      b.innerHTML = tabChat();
      const nl = $('.log', b); if (nl && atEnd) nl.scrollTop = nl.scrollHeight;
    } else if (tab === 'loi-noi') {
      const log = $('.log', b), atEnd = !log || log.scrollHeight - log.scrollTop - log.clientHeight < 40;
      b.innerHTML = tabSpeech();
      const nl = $('.log', b); if (nl && atEnd) nl.scrollTop = nl.scrollHeight;
    } else if (tab === 'thanh-vien') b.innerHTML = tabMembers();
    else if (tab === 'cai-dat') { if (!settingsDrawn) { b.innerHTML = tabSettings(); settingsDrawn = true; } else syncToggles(); }
  }

  function tabPeople() {
    const now = Date.now();
    const tools = `<div class="toolbar">
      <button class="btn sm" data-a="muteAll">Tắt mic tất cả</button>
      <button class="btn sm" data-a="lockAll">Tắt và khóa mic tất cả</button>
      <button class="btn sm" data-a="lowerAll">Hạ tất cả tay</button>
      ${d.spotlight ? '<button class="btn sm" data-a="unspot">Bỏ ghim người nói</button>' : ''}
      <button class="btn sm danger" data-a="endCall">Kết thúc cuộc gọi của mọi người</button></div>`;
    if (!d.users.length) return `${tools}<div class="empty">Không có ai trong phòng.</div>`;
    return `${tools}<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Người tham gia</th><th class="hide-sm">Ngôn ngữ</th><th>Trạng thái</th><th class="hide-sm">Vào lúc</th><th class="hide-sm">Thiết bị · IP</th><th></th></tr></thead><tbody>
      ${d.users.map((u) => `<tr>
        <td><div class="person"><span class="av" style="background:${esc(u.color || '#64748b')}">${esc(initials(u.name))}</span><div class="cell-title"><b>${esc(u.name)}</b><small>${ROLE[u.role] || u.role}</small></div></div></td>
        <td class="hide-sm">${esc(LN(u.lang))}</td>
        <td><div class="st">${u.inCall ? `<span class="${u.micLocked ? 'lock' : u.mic ? 'on' : ''}">${u.micLocked ? 'Mic bị khóa' : u.mic ? 'Mic bật' : 'Mic tắt'}</span><span class="${u.cam ? 'on' : ''}">${u.cam ? 'Camera bật' : 'Camera tắt'}</span>${u.screen ? '<span class="on">Đang chia sẻ</span>' : ''}` : `<span>Chỉ trò chuyện</span>${u.micLocked ? '<span class="lock">Mic bị khóa</span>' : ''}`}${u.hand ? '<span class="hand">Giơ tay</span>' : ''}${d.spotlight === u.uid ? '<span class="on">Đang được ghim</span>' : ''}</div></td>
        <td class="hide-sm">${fmtTime(u.joinedAt)} <small class="hint">· ${dur(now - u.joinedAt)}</small></td>
        <td class="hide-sm"><small class="mono">${esc(u.did ? u.did.slice(0, 8) : '—')} · ${esc(u.ip || '—')}</small></td>
        <td class="r"><span class="menu-anchor"><button class="btn sm" data-menu="user" data-id="${esc(u.id)}">Thao tác ▾</button></span></td></tr>`).join('')}
      </tbody></table></div>`;
  }
  function userMenu(u) {
    const it = [];
    if (u.inCall && u.mic) it.push(['mute', 'Tắt mic']);
    if (!u.micLocked) it.push(['muteLock', 'Tắt và khóa mic']); else it.push(['unlockMic', 'Mở khóa mic']);
    if (u.inCall && !u.mic) it.push(['askUnmute', 'Mời bật mic']);
    if (u.cam) it.push(['stopCam', 'Tắt camera']);
    if (u.screen) it.push(['stopScreen', 'Dừng chia sẻ màn hình']);
    if (u.hand) it.push(['lowerHand', 'Hạ tay']);
    it.push(d.spotlight === u.uid ? ['unspot', 'Bỏ ghim'] : ['spotlight', 'Ghim cho mọi người xem']);
    if (u.role !== 'host') it.push(u.role === 'cohost' ? ['cohostOff', 'Bỏ quyền đồng chủ phòng'] : ['cohostOn', 'Cấp quyền đồng chủ phòng']);
    if (u.inCall) it.push(['removeFromCall', 'Đưa ra khỏi cuộc gọi']);
    it.push('-', ['kick', 'Mời ra khỏi phòng', 'bad'], ['block:device', 'Chặn thiết bị này và mời ra', 'bad'], ['block:ip', 'Chặn địa chỉ IP và mời ra', 'bad'], ['block:name', 'Chặn theo tên và mời ra', 'bad']);
    return it;
  }
  async function onUserAction(u, k) {
    const name = u.name;
    switch (k) {
      case 'mute': return mod('mute', u.id, false, `Đã tắt mic của ${name}`);
      case 'muteLock': return mod('mute', u.id, true, `Đã tắt và khóa mic của ${name}`);
      case 'unlockMic': return mod('unlockMic', u.id, null, `Đã mở khóa mic cho ${name}`);
      case 'askUnmute': return mod('askUnmute', u.id, null, `Đã mời ${name} bật mic`);
      case 'stopCam': return mod('stopCam', u.id, null, `Đã tắt camera của ${name}`);
      case 'stopScreen': return mod('stopScreen', u.id, null, `Đã dừng chia sẻ của ${name}`);
      case 'lowerHand': return mod('lowerHand', u.id, null, `Đã hạ tay ${name}`);
      case 'spotlight': return mod('spotlight', u.id, null, `Đã ghim ${name}`);
      case 'unspot': return mod('spotlight', null, null, 'Đã bỏ ghim');
      case 'cohostOn': return mod('cohost', u.id, true, `${name} là đồng chủ phòng`);
      case 'cohostOff': return mod('cohost', u.id, false, `${name} không còn là đồng chủ phòng`);
      case 'removeFromCall': return mod('removeFromCall', u.id, null, `Đã đưa ${name} ra khỏi cuộc gọi`);
      case 'kick':
        if (await confirmBox({ title: `Mời ${name} ra khỏi phòng?`, text: 'Người này sẽ bị đưa ra ngay và không vào lại được bằng link cũ.', ok: 'Mời ra', danger: true })) return mod('kick', u.id, null, `Đã mời ${name} ra`);
        return null;
      default:
        if (k.startsWith('block:')) {
          const type = k.slice(6), label = { device: 'thiết bị', ip: 'địa chỉ IP', name: 'tên' }[type];
          if (await confirmBox({ title: `Chặn ${name} theo ${label}?`, text: `Người này bị mời ra và không vào được bất kỳ phòng nào nữa. Bạn có thể gỡ chặn ở mục "Chặn & giới hạn".`, ok: 'Chặn', danger: true })) {
            return run(() => api(`${base}/block`, { target: u.id, type }), `Đã chặn ${name}`);
          }
        }
        return null;
    }
  }
  function tabWaiting() {
    const lobbyOff = !d.settings.lobby;
    const tools = `<div class="toolbar"><button class="btn sm primary" data-a="admitAll" ${d.waiting.length ? '' : 'disabled'}>Duyệt tất cả</button><button class="btn sm danger" data-a="denyAll" ${d.waiting.length ? '' : 'disabled'}>Từ chối tất cả</button>
      <span class="hint" style="align-self:center;margin-left:auto">Phòng chờ đang ${lobbyOff ? '<b>tắt</b> (khách vào thẳng, chỉ người đã rời phải xin vào lại)' : '<b>bật</b> (khách phải được duyệt)'}</span></div>`;
    if (!d.waiting.length) return `${tools}<div class="empty">Không có ai đang chờ.</div>`;
    return `${tools}<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Người xin vào</th><th class="hide-sm">Ngôn ngữ</th><th>Chờ từ</th><th class="hide-sm">Thiết bị · IP</th><th></th></tr></thead><tbody>
      ${d.waiting.map((w) => `<tr><td class="cell-title"><b>${esc(w.name)}</b>${w.rejoin ? '<small>Đã rời phòng, xin vào lại</small>' : '<small>Khách mới</small>'}</td>
        <td class="hide-sm">${esc(LN(w.lang))}</td><td>${ago(w.ts)}</td>
        <td class="hide-sm"><small class="mono">${esc(w.did ? w.did.slice(0, 8) : '—')} · ${esc(w.ip || '—')}</small></td>
        <td class="r"><div class="row" style="justify-content:flex-end"><button class="btn sm primary" data-a="admit" data-id="${esc(w.id)}">Duyệt</button><button class="btn sm" data-a="deny" data-id="${esc(w.id)}">Từ chối</button>
          <span class="menu-anchor"><button class="btn sm danger" data-menu="wblock" data-id="${esc(w.id)}">Chặn ▾</button></span></div></td></tr>`).join('')}
      </tbody></table></div>`;
  }
  function tabChat() {
    const list = d.messages.filter((m) => chatMode === 'all' || m.type !== 'system');
    const tools = `<div class="toolbar"><div class="seg" id="chatSeg"><button data-cm="all" class="${chatMode === 'all' ? 'on' : ''}">Tất cả</button><button data-cm="msg" class="${chatMode === 'msg' ? 'on' : ''}">Chỉ tin nhắn</button></div>
      <span class="hint" style="align-self:center;margin-left:auto">Bao gồm cả tin nhắn riêng. Người trong phòng không biết bạn đang xem.</span></div>`;
    if (!list.length) return `${tools}<div class="empty">Chưa có tin nhắn${d.meeting ? ' trong phiên họp này' : ''}.</div>`;
    return `${tools}<div class="log">${list.map((m) => (m.type === 'system'
      ? `<div class="msg sys"><span class="tm">${fmtTime(m.ts)}</span><span>${esc(m.name)} ${m.kind === 'join' ? 'đã vào phòng' : m.kind === 'leave' ? 'đã rời phòng' : esc(m.kind || '')}</span></div>`
      : `<div class="msg"><span class="tm">${fmtTime(m.ts)}</span><div class="bd"><b style="color:${esc(m.color || 'inherit')}">${esc(m.name)}</b>${m.dm ? `<span class="badge warn">Riêng → ${esc(m.toName)}</span> ` : ''}
          ${m.deleted ? `<span class="gone">Tin nhắn đã bị xóa${m.delBy ? ` bởi ${esc(m.delBy)}` : ''}</span>` : m.file ? `<a href="${esc(m.file.url)}" target="_blank" rel="noopener">${esc(m.file.name)}</a> ${esc(m.text)}` : esc(m.text)}</div>
          ${m.deleted ? '' : `<button class="btn sm danger del" data-a="delMsg" data-id="${esc(m.id)}" title="Xóa tin nhắn này">Xóa</button>`}</div>`)).join('')}</div>`;
  }
  function tabSpeech() {
    const sp = d.meeting?.speech || [];
    if (!sp.length) return `<div class="empty">${d.meeting ? 'Chưa ghi nhận lời nói nào. Lời nói được ghi khi người tham gia bật mic và phụ đề trong cuộc gọi.' : 'Phòng đang trống.'}</div>`;
    return `<div class="toolbar"><span class="hint">${d.meeting.speechCount > sp.length ? `Hiển thị ${sp.length} câu gần nhất trên tổng ${d.meeting.speechCount} câu. ` : ''}Toàn bộ nội dung được lưu vào lịch sử khi cuộc họp kết thúc.</span></div>
      <div class="log">${sp.map((s) => `<div class="msg"><span class="tm">${fmtTime(s.ts)}</span><div class="bd"><b>${esc(s.name)}</b><span class="badge">${esc(LN(s.lang))}</span> ${esc(s.text)}</div></div>`).join('')}</div>`;
  }
  function tabMembers() {
    const p = d.meeting?.participants || [];
    return `<div class="card-h"><h2>Đã tham gia phiên họp này</h2><span class="sub">${p.length} người</span></div>
      ${p.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tên</th><th>Vai trò</th><th class="hide-sm">Ngôn ngữ</th><th>Vào lần đầu</th></tr></thead><tbody>
        ${p.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${ROLE[x.role] || esc(x.role)}</td><td class="hide-sm">${esc(LN(x.lang))}</td><td>${fmtTime(x.firstTs)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Chưa có phiên họp nào đang diễn ra.</div>'}
      <div class="card-h" style="border-top:1px solid var(--line2)"><h2>Khách đã được duyệt vào phòng</h2><span class="sub">${d.members.length} người · vào lại không cần chờ</span>
        <div class="right">${d.summary.banned ? `<button class="btn sm" data-a="unban">Gỡ lệnh mời ra (${d.summary.banned})</button>` : ''}</div></div>
      ${d.members.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Tên</th><th>Vai trò</th><th>Tình trạng</th></tr></thead><tbody>
        ${d.members.map((x) => `<tr><td><b>${esc(x.name)}</b></td><td>${ROLE[x.role] || esc(x.role)}</td><td>${x.left ? '<span class="badge">Đã rời (phải xin vào lại)</span>' : x.leftAt ? `<span class="badge warn">Mất kết nối ${ago(x.leftAt)}</span>` : '<span class="badge ok">Được vào thẳng</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">Chưa có khách nào được duyệt.</div>'}`;
  }
  const FLAGS = [
    ['lobby', 'Phòng chờ', 'Khách mới phải được chủ phòng hoặc bạn duyệt trước khi vào.'],
    ['locked', 'Khóa phòng', 'Không ai vào thêm được, kể cả khách đã được duyệt trước đó.'],
    ['allowUnmute', 'Cho phép tự bật mic', 'Tắt mục này: người bị tắt mic không tự bật lại được.'],
    ['allowShare', 'Cho phép chia sẻ màn hình', 'Tắt mục này: chỉ chủ phòng và đồng chủ phòng được chia sẻ.'],
    ['allowChat', 'Cho phép trò chuyện nhóm', 'Tắt mục này: chỉ chủ phòng và đồng chủ phòng được nhắn vào nhóm.'],
    ['allowPrivate', 'Cho phép nhắn riêng', 'Cho phép khách nhắn tin riêng với nhau.'],
    ['allowAnnotate', 'Cho phép vẽ chú thích', 'Cho phép mọi người vẽ, ghi chú lên ảnh và tài liệu được chia sẻ.'],
  ];
  function tabSettings() {
    return `<div class="card-b"><div class="form-grid">
        <label class="field"><span>Tên phòng</span><input id="sTitle" maxlength="60" value="${esc(d.summary.title)}" placeholder="Chưa đặt tên"></label>
        <div class="field"><span>Link mời</span><div class="row"><input class="in mono" readonly value="${esc(d.link)}"><button class="btn sm" data-a="copy">Sao chép</button></div></div>
      </div>
      <label class="field"><span>Bối cảnh cho bản dịch</span><textarea id="sCtx" rows="3" maxlength="3000" placeholder="Ví dụ: Cuộc họp về xuất khẩu nông sản; các thuật ngữ: FOB, C/O, Incoterms…">${esc(d.settings.context || '')}</textarea><small>Giúp bản dịch hiểu đúng chủ đề và giữ nguyên thuật ngữ chuyên ngành.</small></label>
      <button class="btn primary" data-a="saveInfo">Lưu tên và bối cảnh</button></div>
      <div class="card-h" style="border-top:1px solid var(--line2)"><h2>Quyền trong phòng</h2><span class="sub">Áp dụng ngay khi bật/tắt</span></div>
      <div class="card-b" style="padding-top:4px">${FLAGS.map(([k, l, h]) => `<div class="sw-row"><div class="t"><b>${l}</b><small>${h}</small></div><label class="sw"><input type="checkbox" data-flag="${k}" ${d.settings[k] ? 'checked' : ''}><span></span></label></div>`).join('')}</div>`;
  }
  function syncToggles() { for (const el of $$('[data-flag]')) if (document.activeElement !== el) el.checked = !!d.settings[el.dataset.flag]; }

  // ---- sự kiện ----
  main.addEventListener('change', (e) => {
    const f = e.target.dataset?.flag; if (!f) return;
    const label = FLAGS.find((x) => x[0] === f)[1];
    setRoom({ [f]: e.target.checked }, `${label}: ${e.target.checked ? 'đã bật' : 'đã tắt'}`);
  });
  main.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]');
    if (tb) { tab = tb.dataset.tab; settingsDrawn = false; history.replaceState(null, '', `#/phong/${encodeURIComponent(id)}/${tab}`); drawTabs(); drawTab(); return; }
    const cm = e.target.closest('[data-cm]');
    if (cm) { chatMode = cm.dataset.cm; drawTab(); return; }
    const mb = e.target.closest('[data-menu]');
    if (mb) {
      e.stopPropagation();
      if (openMenu && openMenu.parentElement === mb.parentElement) return closeMenu();
      if (mb.dataset.menu === 'more') {
        return showMenu(mb, [['unban', `Gỡ lệnh mời ra (${d?.summary.banned || 0} người)`], ['refresh', 'Tải lại dữ liệu'], '-', ['delete', 'Xóa phòng này', 'bad']], async (k) => {
          if (k === 'refresh') return ctl.now();
          if (k === 'unban') return run(() => api(`${base}/unban`, {}), (r) => `Đã gỡ ${r.cleared} lệnh mời ra`);
          if (k === 'delete' && await confirmBox({ title: 'Xóa phòng này?', text: 'Mọi người trong phòng bị đưa ra, link mời không dùng được nữa. Nội dung cuộc họp đang diễn ra vẫn được lưu vào lịch sử.', ok: 'Xóa phòng', danger: true })) {
            const r = await act(() => api(`${base}/delete`, {}), 'Đã xóa phòng');
            if (r) location.hash = '#/cuoc-hop';
          }
        });
      }
      if (mb.dataset.menu === 'user') { const u = d.users.find((x) => x.id === mb.dataset.id); if (u) showMenu(mb, userMenu(u), (k) => onUserAction(u, k)); return; }
      if (mb.dataset.menu === 'wblock') {
        const w = d.waiting.find((x) => x.id === mb.dataset.id); if (!w) return;
        return showMenu(mb, [['device', 'Chặn thiết bị này', 'bad'], ['ip', 'Chặn địa chỉ IP', 'bad'], ['name', 'Chặn theo tên', 'bad']], (type) => run(() => api(`${base}/block`, { target: w.id, type }), `Đã chặn ${w.name}`));
      }
      return;
    }
    const b = e.target.closest('[data-a]'); if (!b || !d) return;
    const a = b.dataset.a;
    switch (a) {
      case 'copy': try { await navigator.clipboard.writeText(d.link); toast('Đã sao chép link mời', 'ok'); } catch { toast(d.link); } break;
      case 'enter':
        if (await confirmBox({ title: 'Vào phòng với quyền chủ phòng?', text: 'Phòng mở trong thẻ mới. Mọi người sẽ thấy bạn như chủ phòng. Để xem mà không ai biết, hãy dùng các thẻ Trò chuyện và Lời nói ở trang này.', ok: 'Vào phòng' })) {
          const r = await act(() => api(`${base}/host-link`)); if (r) window.open(r.url, '_blank', 'noopener');
        }
        break;
      case 'announce': {
        const v = await formBox({ title: 'Gửi thông báo vào phòng', text: 'Thông báo hiện ngay trên màn hình của mọi người trong phòng, kèm tiếng chuông.', fields: [{ name: 'text', label: 'Nội dung', rows: 3, max: 500, placeholder: 'Ví dụ: Cuộc họp sẽ kết thúc sau 5 phút.' }], ok: 'Gửi thông báo' });
        if (v?.text?.trim()) run(() => api(`${base}/announce`, { text: v.text }), (r) => `Đã gửi tới ${r.sent} người`);
        break;
      }
      case 'lock': setRoom({ locked: !d.settings.locked }, d.settings.locked ? 'Đã mở khóa phòng' : 'Đã khóa phòng'); break;
      case 'end':
        if (await confirmBox({ title: 'Kết thúc cuộc họp cho mọi người?', text: 'Mọi người bị đưa ra khỏi phòng. Nội dung được lưu vào lịch sử và biên bản được gửi cho người đã đăng ký.', ok: 'Kết thúc cuộc họp', danger: true })) meeting('end', {}, 'Đã kết thúc cuộc họp');
        break;
      case 'ext': meeting('extend', { min: Number(b.dataset.v) }, `Đã gia hạn thêm ${b.dataset.v} phút`); break;
      case 'setLimit': { const v = Number($('#limitIn').value); meeting('setLimit', { min: v }, v ? `Đã đặt thời lượng ${v} phút` : 'Đã bỏ giới hạn thời lượng'); break; }
      case 'muteAll': mod('muteAll', null, false, 'Đã tắt mic mọi người'); break;
      case 'lockAll': mod('muteAll', null, true, 'Đã tắt và khóa mic mọi người'); break;
      case 'lowerAll': mod('lowerAll', null, null, 'Đã hạ tất cả tay'); break;
      case 'unspot': mod('spotlight', null, null, 'Đã bỏ ghim'); break;
      case 'endCall': if (await confirmBox({ title: 'Kết thúc cuộc gọi của mọi người?', text: 'Mọi người rời cuộc gọi thoại/video nhưng vẫn ở trong phòng để trò chuyện.', ok: 'Kết thúc cuộc gọi', danger: true })) mod('endCall', null, null, 'Đã kết thúc cuộc gọi'); break;
      case 'admit': mod('admit', b.dataset.id, null, 'Đã duyệt'); break;
      case 'deny': mod('deny', b.dataset.id, null, 'Đã từ chối'); break;
      case 'admitAll': mod('admit', '*', null, 'Đã duyệt tất cả'); break;
      case 'denyAll': if (await confirmBox({ title: 'Từ chối tất cả người đang chờ?', ok: 'Từ chối tất cả', danger: true })) mod('deny', '*', null, 'Đã từ chối tất cả'); break;
      case 'delMsg': if (await confirmBox({ title: 'Xóa tin nhắn này?', text: 'Tin nhắn bị xóa với mọi người trong phòng.', ok: 'Xóa', danger: true })) run(() => api(`${base}/delete-msg`, { id: b.dataset.id }), 'Đã xóa tin nhắn'); break;
      case 'unban': run(() => api(`${base}/unban`, {}), (r) => `Đã gỡ ${r.cleared} lệnh mời ra`); break;
      case 'saveInfo': run(() => api(`${base}/settings`, { title: $('#sTitle').value, context: $('#sCtx').value }), 'Đã lưu'); break;
      default:
    }
  });

  const ctl = poll(async () => {
    try { d = await api(base); }
    catch (e) {
      if (/Không tìm thấy phòng/.test(e.message)) { main.innerHTML = '<div class="card"><div class="empty">Phòng này không còn tồn tại. <a href="#/cuoc-hop">Quay lại danh sách</a></div></div>'; ctl(); return; }
      throw e;
    }
    drawHead(); drawClock(); drawStats(); drawTabs(); drawTab();
  }, 3000);
  return () => { ctl(); clearInterval(ticker); };
}

// ================= Lịch sử họp =================
function viewHistory(main, [openId]) {
  let items = [], Q = '', sel = new Set();
  main.innerHTML = `<div class="ph"><div><h1>Lịch sử họp</h1><p>Toàn bộ chat (kể cả tin nhắn riêng), lời nói đã nhận dạng và biên bản của các cuộc họp đã kết thúc.</p></div>
    <div class="acts"><button class="btn danger" id="delSel" disabled>Xóa mục đã chọn</button></div></div>
  <form class="card card-b row" id="f" style="margin-bottom:16px">
    <input class="in" id="q" placeholder="Tìm theo nội dung, tên người, tên phòng…" style="flex:2">
    <label class="hint">Từ <input class="in" type="date" id="from" style="width:auto"></label>
    <label class="hint">Đến <input class="in" type="date" id="to" style="width:auto"></label>
    <button class="btn primary" type="submit">Tìm</button></form>
  <div class="hist"><div class="card hist-list" id="list"></div><div class="card" id="detail"><div class="empty">Chọn một cuộc họp để xem chi tiết.</div></div></div>`;
  const hl = (s) => { const e = esc(s); if (!Q) return e; const q = esc(Q), i = e.toLowerCase().indexOf(q.toLowerCase()); return i < 0 ? e : `${e.slice(0, i)}<mark>${e.slice(i, i + q.length)}</mark>${e.slice(i + q.length)}`; };
  const fmt = (ts, tz, o) => new Date(ts).toLocaleString('vi-VN', { timeZone: tz || undefined, ...o });
  const updDel = () => { const b = $('#delSel'); b.disabled = !sel.size; b.textContent = sel.size ? `Xóa ${sel.size} mục đã chọn` : 'Xóa mục đã chọn'; };
  async function load() {
    Q = $('#q').value.trim();
    const p = new URLSearchParams({ q: Q, from: $('#from').value, to: $('#to').value });
    try { items = await api(`/api/admin/history?${p}`); } catch (e) { $('#list').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    sel = new Set([...sel].filter((x) => items.some((a) => a.id === x))); updDel();
    $('#list').innerHTML = items.length ? items.map((a) => `<div class="hist-item" data-id="${esc(a.id)}">
      <div class="row" style="gap:8px;flex-wrap:nowrap;align-items:flex-start"><input type="checkbox" data-sel="${esc(a.id)}" ${sel.has(a.id) ? 'checked' : ''} aria-label="Chọn">
      <div style="min-width:0"><b>${esc(a.title || `Phòng ${a.roomId}`)}</b>
      <small>${fmt(a.startedAt, a.tz, { dateStyle: 'medium', timeStyle: 'short' })} · ${Math.max(1, Math.round((a.endedAt - a.startedAt) / 60000))} phút · ${a.messages} tin · ${a.participants.length} người</small>
      <small>${esc(a.participants.join(', '))}</small>
      ${a.hits.map((h) => `<div class="hit"><b style="display:inline">${esc(h.name)}:</b> ${hl(h.text)}</div>`).join('')}
      ${a.hitCount > a.hits.length ? `<small>+${a.hitCount - a.hits.length} kết quả khác</small>` : ''}</div></div></div>`).join('')
      : `<div class="empty">Chưa có cuộc họp nào${Q ? ' khớp với từ khóa' : ''}.</div>`;
  }
  async function open(id) {
    $$('.hist-item').forEach((x) => x.classList.toggle('on', x.dataset.id === id));
    history.replaceState(null, '', `#/lich-su/${encodeURIComponent(id)}`);
    $('#detail').innerHTML = '<div class="empty">Đang tải…</div>';
    let a; try { a = await api(`/api/admin/history/${encodeURIComponent(id)}`); } catch (e) { $('#detail').innerHTML = `<div class="empty">${esc(e.message)}</div>`; return; }
    const tz = a.tz, t = (ts) => fmt(ts, tz, { hour: '2-digit', minute: '2-digit' });
    const mn = (a.minutes && (a.minutes.vi?.ai ? a.minutes.vi : Object.values(a.minutes).find((x) => x.ai))) || null;
    const dd = mn?.data;
    const rows = [
      ...(a.messages || []).map((m) => ({ ts: m.ts, html: m.type === 'system'
        ? `<div class="msg sys"><span class="tm">${t(m.ts)}</span><span>${esc(m.name)} ${m.kind === 'join' ? 'vào phòng' : 'rời phòng'}</span></div>`
        : `<div class="msg"><span class="tm">${t(m.ts)}</span><div class="bd"><b>${esc(m.name)}</b>${m.dm ? `<span class="badge warn">Riêng → ${esc(m.toName)}</span> ` : ''}${m.deleted ? '<span class="gone">(đã xóa)</span>' : m.type === 'file' ? `<a href="${esc(m.file?.url)}" target="_blank" rel="noopener">${esc(m.file?.name)}</a> ${hl(m.text || '')}` : hl(m.card || m.text)}
          ${m.translations?.vi && m.lang !== 'vi' ? `<span class="tr">→ ${esc(m.translations.vi)}</span>` : ''}</div></div>` })),
      ...(a.speech || []).map((s) => ({ ts: s.ts, html: `<div class="msg"><span class="tm">${t(s.ts)}</span><div class="bd"><b>${esc(s.name)}</b><span class="badge info">Lời nói</span> ${hl(s.text)}</div></div>` })),
    ].sort((x, y) => x.ts - y.ts);
    const sec = (title, body) => `<div class="card-h" style="border-top:1px solid var(--line2)"><h2>${title}</h2></div><div class="card-b">${body}</div>`;
    const ul = (arr) => `<ul class="steps">${arr.map((x) => `<li>${esc(typeof x === 'string' ? x : x.text || x.decision || JSON.stringify(x))}</li>`).join('')}</ul>`;
    const enc = encodeURIComponent(a.id);
    $('#detail').innerHTML = `<div class="card-h"><div><h2>${esc(a.title || `Phòng ${a.roomId}`)}</h2>
        <div class="sub">${fmt(a.startedAt, tz)} → ${fmt(a.endedAt, tz, { hour: '2-digit', minute: '2-digit' })} · ${Math.max(1, Math.round((a.endedAt - a.startedAt) / 60000))} phút · phòng <span class="mono">${esc(a.roomId)}</span></div></div></div>
      <div class="card-b"><div class="row">
        <a class="btn primary sm" href="/api/admin/history/${enc}/docx?lang=vi">Tải biên bản Word (Tiếng Việt)</a>
        <a class="btn sm" href="/api/admin/history/${enc}/docx?lang=en">Word (Tiếng Anh)</a>
        <a class="btn sm" href="/api/admin/history/${enc}/txt">Tải toàn bộ chat (.txt)</a>
        <button class="btn sm danger" id="delOne">Xóa cuộc họp này</button></div>
        <dl class="sys-list" style="margin-top:14px"><dt>Người tham gia</dt><dd>${esc(Object.values(a.participants || {}).map((p) => p.name).join(', ') || '—')}</dd>
        ${a.subscribers?.length ? `<dt>Biên bản qua email</dt><dd>Đã gửi ${a.subscribers.filter((s) => s.sent).length}/${a.subscribers.length} người</dd>` : ''}</dl></div>
      ${dd?.summary ? sec('Tóm tắt', `<div>${esc(dd.summary)}</div>`) : ''}
      ${dd?.decisions?.length ? sec('Quyết định', ul(dd.decisions)) : ''}
      ${dd?.tasks?.length ? sec('Phân công', `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>#</th><th>Công việc</th><th>Người thực hiện</th><th>Thời hạn</th></tr></thead><tbody>${dd.tasks.map((x, i) => `<tr><td>${i + 1}</td><td>${esc(x.task)}</td><td>${esc(x.owner || '—')}</td><td>${esc(x.deadline || '—')}</td></tr>`).join('')}</tbody></table></div>`) : ''}
      ${sec(`Toàn bộ nội dung (${rows.length})`, `<div class="log" style="padding:0">${rows.map((r) => r.html).join('') || '<div class="empty">Trống</div>'}</div>`)}`;
    $('#delOne').onclick = async () => {
      if (!await confirmBox({ title: 'Xóa cuộc họp này khỏi lịch sử?', text: 'Xóa vĩnh viễn, không thể khôi phục.', ok: 'Xóa vĩnh viễn', danger: true })) return;
      if (await act(() => api('/api/admin/history/delete', { ids: [a.id] }), 'Đã xóa')) { $('#detail').innerHTML = '<div class="empty">Đã xóa cuộc họp.</div>'; history.replaceState(null, '', '#/lich-su'); load(); }
    };
  }
  $('#list').addEventListener('click', (e) => {
    const cb = e.target.closest('[data-sel]');
    if (cb) { if (cb.checked) sel.add(cb.dataset.sel); else sel.delete(cb.dataset.sel); updDel(); return; }
    const it = e.target.closest('.hist-item'); if (it) open(it.dataset.id);
  });
  $('#delSel').onclick = async () => {
    if (!sel.size || !await confirmBox({ title: `Xóa ${sel.size} cuộc họp khỏi lịch sử?`, text: 'Xóa vĩnh viễn, không thể khôi phục.', ok: 'Xóa vĩnh viễn', danger: true })) return;
    if (await act(() => api('/api/admin/history/delete', { ids: [...sel] }), (r) => `Đã xóa ${r.deleted ?? sel.size} cuộc họp`)) { sel.clear(); $('#detail').innerHTML = '<div class="empty">Chọn một cuộc họp để xem chi tiết.</div>'; load(); }
  };
  $('#f').onsubmit = (e) => { e.preventDefault(); load(); };
  load().then(() => { if (openId) open(openId); });
}

// ================= Thống kê =================
function viewStats(main) {
  let days = 30;
  main.innerHTML = `<div class="ph"><div><h1>Thống kê</h1><p>Số cuộc họp, biên bản và email theo ngày.</p></div>
    <div class="seg" id="seg"><button data-d="7">7 ngày</button><button data-d="30" class="on">30 ngày</button><button data-d="90">90 ngày</button></div></div>
  <div class="kpis" id="kpis"></div>
  <div class="card"><div class="card-h"><h2>Cuộc họp mỗi ngày</h2></div><div class="card-b"><div class="bars" id="bars"></div></div></div>
  <div class="card" style="margin-top:16px"><div class="card-h"><h2>Chi tiết theo ngày</h2></div><div id="tbl"></div></div>`;
  async function load() {
    let s; try { s = await api(`/api/admin/stats?days=${days}`); } catch (e) { toast(e.message, 'bad'); return; }
    const by = Object.fromEntries(s.series.map((x) => [x.date, x]));
    const list = [];
    for (let i = days - 1; i >= 0; i--) { const dt = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); list.push(by[dt] || { date: dt, meetings: 0, minutes: 0, mail: 0, archived: 0 }); }
    const sum = list.reduce((a, x) => ({ meetings: a.meetings + x.meetings, minutes: a.minutes + x.minutes, mail: a.mail + x.mail, archived: a.archived + x.archived }), { meetings: 0, minutes: 0, mail: 0, archived: 0 });
    const k = (l, v, sub) => `<div class="card kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${sub}</div></div>`;
    $('#kpis').innerHTML = k('Cuộc họp', sum.meetings, `${days} ngày qua`) + k('Đang diễn ra', s.live, 'ngay lúc này') + k('Biên bản AI đã lập', sum.minutes, `${days} ngày qua`) + k('Email đã gửi', sum.mail, 'thông báo và biên bản') + k('Đã lưu vào lịch sử', sum.archived, 'cuộc họp có nội dung');
    const max = Math.max(1, ...list.map((x) => x.meetings));
    const step = days > 31 ? 7 : days > 7 ? 3 : 1;
    $('#bars').innerHTML = list.map((x, i) => `<div class="b" title="${x.date}: ${x.meetings} cuộc họp">${x.meetings ? `<em>${x.meetings}</em>` : ''}<i class="${x.meetings ? '' : 'z'}" style="height:${Math.max(2, (x.meetings / max) * 140)}px"></i><small>${i % step === 0 || i === list.length - 1 ? x.date.slice(8, 10) + '/' + x.date.slice(5, 7) : '&nbsp;'}</small></div>`).join('');
    const rows = list.filter((x) => x.meetings || x.minutes || x.mail || x.archived).reverse();
    $('#tbl').innerHTML = rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Ngày</th><th class="r">Cuộc họp</th><th class="r">Biên bản AI</th><th class="r">Email</th><th class="r">Lưu lịch sử</th></tr></thead><tbody>
      ${rows.map((x) => `<tr><td>${new Date(x.date).toLocaleDateString('vi-VN', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}</td><td class="r num">${x.meetings}</td><td class="r num">${x.minutes}</td><td class="r num">${x.mail}</td><td class="r num">${x.archived}</td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">Chưa có hoạt động trong khoảng thời gian này.</div>';
  }
  $('#seg').onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; days = Number(b.dataset.d); $$('#seg button').forEach((x) => x.classList.toggle('on', x === b)); load(); };
  load();
}

// ================= Cài đặt dùng chung =================
async function saveSettings(patch, ok = 'Đã lưu cài đặt') {
  const cur = await api('/api/admin/settings');
  return act(() => api('/api/admin/settings', { ...cur, ...patch, notify: { ...cur.notify, ...(patch.notify || {}) } }), ok);
}

// ================= Từ điển thuật ngữ chung =================
function viewGlossary(main) {
  main.innerHTML = `<div class="ph"><div><h1>Từ điển thuật ngữ</h1><p>Tên sản phẩm, tên riêng và thuật ngữ của công ty. Áp dụng cho mọi phòng họp: bản dịch chat, lời nói, góp ý tài liệu và AI rà tài liệu.</p></div></div>
  <div class="grid2">
    <form class="card" id="gl"><div class="card-h"><h2>Danh sách thuật ngữ</h2><span class="sub" id="glc"></span></div><div class="card-b">
      <label class="field"><span>Mỗi dòng một thuật ngữ</span><textarea name="glossary" rows="16" maxlength="8000" spellcheck="false" placeholder="PolyMeet = giữ nguyên, không dịch&#10;Gói Vàng = Gold Plan (EN) / ゴールドプラン (JA)&#10;HĐKT = hợp đồng kinh tế = economic contract&#10;C/O = giấy chứng nhận xuất xứ = certificate of origin"></textarea>
      <small>Gợi ý cách viết: <b>thuật ngữ = cách dịch</b>, hoặc <b>tên = giữ nguyên</b>. Có thể ghi cách dịch riêng cho từng ngôn ngữ.</small></label>
      <button class="btn primary" type="submit">Lưu từ điển</button></div></form>
    <div class="card"><div class="card-h"><h2>Hoạt động thế nào</h2></div><div class="card-b">
      <p>Từ điển được gửi kèm mỗi lần AI (Claude) dịch, nên tên sản phẩm và thuật ngữ được dịch thống nhất trong mọi cuộc họp.</p>
      <p>Mỗi phòng vẫn có thể thêm bối cảnh riêng ở <b>Cài đặt phòng</b>; bối cảnh phòng được dùng cùng với từ điển này.</p>
      <p class="hint">Chỉ áp dụng khi có khóa Claude. Các dịch vụ dịch khác (Google, DeepL) không đọc được từ điển.</p>
    </div></div>
  </div>`;
  const f = $('#gl');
  const count = () => { $('#glc').textContent = `${f.glossary.value.split('\n').filter((x) => x.trim()).length} thuật ngữ`; };
  api('/api/admin/settings').then((s) => { f.glossary.value = s.glossary || ''; count(); }).catch((e) => toast(e.message, 'bad'));
  f.glossary.oninput = count;
  f.onsubmit = (e) => { e.preventDefault(); saveSettings({ glossary: f.glossary.value }, 'Đã lưu từ điển'); };
}

// ================= Chặn & giới hạn =================
function viewLimits(main) {
  main.innerHTML = `<div class="ph"><div><h1>Chặn &amp; giới hạn</h1><p>Giới hạn thời lượng, số người và chặn người không mong muốn trên toàn hệ thống.</p></div></div>
  <div class="grid2">
    <form class="card" id="lim"><div class="card-h"><h2>Giới hạn mặc định</h2></div><div class="card-b">
      <label class="field"><span>Thời lượng mỗi cuộc họp (phút)</span><input name="durationMin" type="number" min="0" max="1440"><small>0 = không giới hạn. Áp dụng cho cuộc họp mới; từng phòng có thể gia hạn riêng.</small></label>
      <label class="field"><span>Báo trước khi hết giờ (phút)</span><input name="warnMin" type="number" min="1" max="120"><small>Mọi người trong phòng được báo trước khi cuộc họp tự kết thúc.</small></label>
      <label class="field"><span>Số người tối đa mỗi phòng</span><input name="maxPerRoom" type="number" min="0" max="1000"><small>0 = không giới hạn. Chủ phòng luôn vào được.</small></label>
      <label class="field"><span>Số cuộc họp diễn ra cùng lúc tối đa</span><input name="maxRooms" type="number" min="0" max="1000"><small>0 = không giới hạn. Vượt quá thì không tạo được phòng mới.</small></label>
      <button class="btn primary" type="submit">Lưu giới hạn</button></div></form>
    <div class="card"><div class="card-h"><h2>Thêm người vào danh sách chặn</h2></div><form class="card-b" id="addBlock">
      <label class="field"><span>Chặn theo</span><select name="type"><option value="name">Tên hiển thị</option><option value="ip">Địa chỉ IP</option><option value="device">Mã thiết bị</option></select></label>
      <label class="field"><span>Giá trị</span><input name="value" required maxlength="120" placeholder="Ví dụ: Nguyễn Văn A"></label>
      <label class="field"><span>Ghi chú</span><input name="note" maxlength="200" placeholder="Lý do chặn (tùy chọn)"></label>
      <button class="btn primary" type="submit">Thêm vào danh sách chặn</button>
      <p class="hint" style="margin:10px 0 0">Mẹo: chặn nhanh một người đang trong phòng bằng nút "Thao tác" ở trang chi tiết cuộc họp.</p></form></div>
  </div>
  <div class="card" style="margin-top:16px"><div class="card-h"><h2>Danh sách đang bị chặn</h2><span class="sub" id="bc"></span></div><div id="blocks"></div></div>`;
  const TYPE = { name: 'Tên', ip: 'IP', device: 'Thiết bị' };
  const drawBlocks = (list) => {
    $('#bc').textContent = `${list.length} mục`;
    $('#blocks').innerHTML = list.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>Loại</th><th>Giá trị</th><th class="hide-sm">Ghi chú</th><th class="hide-sm">Thêm lúc</th><th></th></tr></thead><tbody>
      ${list.map((x, i) => `<tr><td><span class="badge">${TYPE[x.type] || x.type}</span></td><td class="mono">${esc(x.value)}</td><td class="hide-sm">${esc(x.note || '')}</td><td class="hide-sm">${fmtDT(x.ts)}</td><td class="r"><button class="btn sm" data-rm="${i}">Gỡ chặn</button></td></tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">Chưa chặn ai.</div>';
    $('#blocks').onclick = async (e) => { const b = e.target.closest('[data-rm]'); if (!b) return; const x = list[Number(b.dataset.rm)]; const r = await act(() => api('/api/admin/blocks/remove', { type: x.type, value: x.value }), 'Đã gỡ chặn'); if (r) drawBlocks(r); };
  };
  api('/api/admin/settings').then((s) => { const f = $('#lim'); for (const k of ['durationMin', 'warnMin', 'maxPerRoom', 'maxRooms']) f.elements[k].value = s[k]; drawBlocks(s.blocked); }).catch((e) => toast(e.message, 'bad'));
  $('#lim').onsubmit = (e) => { e.preventDefault(); const f = e.target; saveSettings({ durationMin: Number(f.durationMin.value), warnMin: Number(f.warnMin.value), maxPerRoom: Number(f.maxPerRoom.value), maxRooms: Number(f.maxRooms.value) }, 'Đã lưu giới hạn'); };
  $('#addBlock').onsubmit = async (e) => { e.preventDefault(); const f = e.target; const r = await act(() => api('/api/admin/blocks', { type: f.elements.type.value, value: f.elements.value.value, note: f.elements.note.value }), 'Đã thêm vào danh sách chặn'); if (r) { drawBlocks(r); f.elements.value.value = ''; f.elements.note.value = ''; } };
}

// ================= Email & thông báo =================
function viewNotify(main) {
  main.innerHTML = `<div class="ph"><div><h1>Email &amp; thông báo</h1><p>Nhận thông báo về các cuộc họp và cấu hình gửi email cho cả hệ thống.</p></div></div>
  <div class="grid2">
    <form class="card" id="nf"><div class="card-h"><h2>Thông báo cho quản trị viên</h2><div class="right" id="mailState"></div></div><div class="card-b">
      <label class="field"><span>Email nhận thông báo</span><input name="notifyEmail" type="email" placeholder="ten@gmail.com"><small id="envMail"></small></label>
      ${[['start', 'Khi có cuộc họp bắt đầu', 'Kèm tên phòng, giờ bắt đầu và link vào phòng.'], ['end', 'Khi cuộc họp kết thúc', 'Kèm biên bản Word và toàn bộ chat để lưu trữ.'], ['timeout', 'Khi cuộc họp hết giờ', 'Cuộc họp tự kết thúc vì không được gia hạn.'], ['kick', 'Khi có người bị mời ra', ''], ['blocked', 'Khi người bị chặn cố vào phòng', '']]
        .map(([k, l, h]) => `<div class="sw-row"><div class="t"><b>${l}</b>${h ? `<small>${h}</small>` : ''}</div><label class="sw"><input type="checkbox" name="n_${k}"><span></span></label></div>`).join('')}
      <div style="margin-top:14px"><button class="btn primary" type="submit">Lưu cài đặt thông báo</button></div></div></form>
    <div class="stack">
      <form class="card" id="inv"><div class="card-h"><h2>Email lịch họp của chủ phòng</h2></div><div class="card-b">
        <div class="sw-row"><div class="t"><b>Cho phép chủ phòng gửi lịch họp</b><small>Chủ phòng gửi email mời kèm lịch (.ics) và nhắc trước 10 phút.</small></div><label class="sw"><input type="checkbox" name="invites"><span></span></label></div>
        <label class="field" style="margin-top:10px"><span>Số email tối đa mỗi phòng mỗi ngày</span><input name="inviteDailyCap" type="number" min="0" max="100000"></label>
        <button class="btn primary" type="submit">Lưu</button></div></form>
      <div class="card"><div class="card-h"><h2>Gửi thư thử</h2></div><div class="card-b"><div class="row"><input class="in" id="testTo" type="email" placeholder="Email nhận thư thử"><button class="btn" id="testMail" type="button">Gửi thư thử</button></div><div class="hint" id="testRes" style="margin-top:8px"></div></div></div>
    </div>
  </div>
  <div class="card" style="margin-top:16px"><div class="card-h"><h2>Gửi email bằng Gmail của bạn</h2><span class="sub">Miễn phí, khoảng 100 thư mỗi ngày, không cần đăng ký dịch vụ nào</span></div><div class="card-b">
    <ol class="steps">
      <li>Bấm <b>Sao chép script</b> bên dưới.</li>
      <li>Mở <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">script.google.com → Dự án mới</a> (đăng nhập Gmail dùng để gửi), xóa nội dung mẫu, dán script vào, bấm biểu tượng hoặc Ctrl + S để lưu.</li>
      <li>Chọn hàm <code>thuGuiMail</code> trên thanh công cụ → bấm <b>Chạy</b> → cấp quyền (Nâng cao → Đi tới dự án → Cho phép). Gmail của bạn nhận một thư thử.</li>
      <li>Bấm <b>Triển khai → Tùy chọn triển khai mới</b> → chọn loại <b>Ứng dụng web</b>. Thực thi với tư cách: <b>Tôi</b>. Người có quyền truy cập: <b>Bất kỳ ai</b> → Triển khai → sao chép <b>URL ứng dụng web</b> (đuôi <code>/exec</code>).</li>
      <li>Dán URL đó vào ô <b>Gmail script</b> ở mục <a href="#/khoa-api">Khóa API</a> rồi bấm Lưu.</li>
    </ol>
    <button class="btn primary" id="copyScript" type="button">Sao chép script</button></div></div>`;
  const nf = $('#nf'), inv = $('#inv');
  api('/api/admin/settings').then((s) => {
    nf.notifyEmail.value = s.notifyEmail || '';
    for (const k of Object.keys(s.notify)) if (nf[`n_${k}`]) nf[`n_${k}`].checked = !!s.notify[k];
    $('#envMail').textContent = s.adminEmailEnv && !s.notifyEmail ? `Đang dùng email lưu trữ: ${s.adminEmailEnv}` : 'Để trống nếu không muốn nhận thông báo.';
    $('#mailState').innerHTML = s.mail ? '<span class="badge ok">Đã cấu hình gửi email</span>' : '<span class="badge bad">Chưa cấu hình gửi email</span>';
    inv.invites.checked = s.invites !== false; inv.inviteDailyCap.value = s.inviteDailyCap;
  }).catch((e) => toast(e.message, 'bad'));
  nf.onsubmit = (e) => { e.preventDefault(); const notify = {}; for (const k of ['start', 'end', 'timeout', 'kick', 'blocked']) notify[k] = nf[`n_${k}`].checked; saveSettings({ notifyEmail: nf.notifyEmail.value.trim(), notify }, 'Đã lưu cài đặt thông báo'); };
  inv.onsubmit = (e) => { e.preventDefault(); saveSettings({ invites: inv.invites.checked, inviteDailyCap: Number(inv.inviteDailyCap.value) }); };
  $('#testMail').onclick = async () => {
    $('#testRes').textContent = 'Đang gửi…';
    try { const j = await api('/api/admin/test-mail', { to: $('#testTo').value.trim() }); $('#testRes').innerHTML = `<span class="badge ok">Đã gửi qua ${esc(PROV[j.via] || j.via)}</span> Kiểm tra hộp thư, kể cả mục Thư rác.`; }
    catch (e) { $('#testRes').innerHTML = `<span class="badge bad">Lỗi</span> ${esc(e.message === 'nomail' ? 'Chưa cấu hình gửi email' : e.message)}`; }
  };
  $('#copyScript').onclick = async (e) => {
    try { const t = await fetch('/api/admin/gmail-script').then((r) => { if (!r.ok) throw 0; return r.text(); }); await navigator.clipboard.writeText(t); e.target.textContent = 'Đã sao chép ✓'; setTimeout(() => (e.target.textContent = 'Sao chép script'), 2500); }
    catch { toast('Không sao chép được script', 'bad'); }
  };
}

// ================= Khóa API =================
const KEY_GROUPS = [
  ['Dịch thuật và biên bản AI', [
    ['ANTHROPIC_API_KEY', 'Claude (Anthropic)', 'Dịch chuẩn, hiểu ngữ cảnh, giữ thuật ngữ; lập biên bản AI. Khuyên dùng nhất.', 'https://console.anthropic.com/settings/keys'],
    ['GOOGLE_TRANSLATE_API_KEY', 'Google Cloud Translation', 'Dịch nhanh nhất cho phụ đề đang nói.', 'https://console.cloud.google.com/apis/credentials'],
    ['DEEPL_API_KEY', 'DeepL', 'Dịch tự nhiên cho các ngôn ngữ châu Âu, Nhật, Hàn, Trung.', 'https://www.deepl.com/your-account/keys'],
  ]],
  ['Giọng đọc AI', [
    ['ELEVENLABS_API_KEY', 'ElevenLabs', 'Giọng đọc tự nhiên nhất, độ trễ thấp.', 'https://elevenlabs.io/app/settings/api-keys'],
    ['OPENAI_API_KEY', 'OpenAI', 'Giọng đọc thay thế (gpt-4o-mini-tts).', 'https://platform.openai.com/api-keys'],
  ]],
  ['Gửi email', [
    ['GMAIL_SCRIPT_URL', 'Gmail script', 'URL ứng dụng web Google Apps Script (đuôi /exec). Xem hướng dẫn ở mục Email & thông báo.', '#/thong-bao'],
    ['BREVO_API_KEY', 'Brevo', 'Dịch vụ gửi email thay thế (miễn phí 300 thư/ngày).', 'https://app.brevo.com/settings/keys/api'],
    ['RESEND_API_KEY', 'Resend', 'Dịch vụ gửi email thay thế (cần xác minh tên miền).', 'https://resend.com/api-keys'],
    ['MAIL_FROM', 'Địa chỉ người gửi', 'Email người gửi đã xác minh trong Brevo hoặc Resend. Không cần khi dùng Gmail script.', 'https://app.brevo.com/senders/list'],
  ]],
  ['Zalo (mời họp, nhắc lịch, nhắc việc)', [
    ['ZALO_ACCESS_TOKEN', 'Access token của OA', 'Token của Zalo Official Account doanh nghiệp, lấy trong trang Zalo for Developers. Cần OA đã xác thực và đăng ký dịch vụ ZNS.', 'https://developers.zalo.me/'],
    ['ZALO_TEMPLATE_INVITE', 'Mã mẫu tin mời họp', 'Mã mẫu ZNS đã được Zalo duyệt. Tham số mẫu đặt tên: title, time, link.', 'https://account.zalo.cloud/'],
    ['ZALO_TEMPLATE_REMIND', 'Mã mẫu tin nhắc lịch', 'Tham số: title, time, link. Mẫu mời họp hoặc nhắc việc nào để trống sẽ dùng chung mã này.', ''],
    ['ZALO_TEMPLATE_TASK', 'Mã mẫu tin nhắc việc', 'Tham số: name, task, deadline, title, link.', ''],
    ['ZALO_APP_ID', 'App ID (tự làm mới token)', 'Tùy chọn. Có App ID, Secret và Refresh token thì hệ thống tự xin token mới khi token cũ hết hạn (khoảng 25 giờ).', ''],
    ['ZALO_APP_SECRET', 'App secret', 'Tùy chọn, đi cùng App ID.', ''],
    ['ZALO_REFRESH_TOKEN', 'Refresh token', 'Tùy chọn, đi cùng App ID.', ''],
  ]],
  ['Cuộc gọi video qua mọi mạng (TURN)', [
    ['CF_TURN_KEY_ID', 'Cloudflare TURN: Key ID', 'Cần khi hai người ở hai mạng khác nhau (4G, Wi-Fi công ty) mà không thấy hình, không nghe tiếng. Tạo trong Cloudflare, mục Realtime, TURN Server. Gói miễn phí 1.000 GB mỗi tháng.', 'https://dash.cloudflare.com/?to=/:account/calls'],
    ['CF_TURN_API_TOKEN', 'Cloudflare TURN: API token', 'Đi cùng Key ID ở trên, hiện một lần lúc tạo khóa.', ''],
    ['TURN_URLS', 'Máy chủ TURN riêng: địa chỉ', 'Chỉ khi tự cài TURN (ví dụ coturn trên VPS). Nhiều địa chỉ cách nhau bằng dấu phẩy, ví dụ turn:turn.congty.vn:3478,turns:turn.congty.vn:5349', ''],
    ['TURN_USERNAME', 'Máy chủ TURN riêng: tên đăng nhập', '', ''],
    ['TURN_CREDENTIAL', 'Máy chủ TURN riêng: mật khẩu', '', ''],
  ]],
  ['Họp đông người 5-30 người (máy chủ trung gian SFU)', [
    ['CF_SFU_APP_ID', 'Cloudflare Realtime: App ID', 'Có khóa này thì mỗi người chỉ gửi một luồng tiếng và hình lên Cloudflare, Cloudflare chia cho cả phòng: họp 8-10 người trên điện thoại, 4G vẫn ổn định. Tạo trong Cloudflare, mục Realtime, Serverless SFU, Create. Dùng chung 1.000 GB miễn phí mỗi tháng với TURN.', 'https://dash.cloudflare.com/?to=/:account/calls'],
    ['CF_SFU_APP_TOKEN', 'Cloudflare Realtime: App token', 'Đi cùng App ID ở trên, hiện một lần lúc tạo ứng dụng.', ''],
  ]],
  ['Lưu trữ', [
    ['ADMIN_EMAIL', 'Email lưu trữ', 'Mỗi cuộc họp kết thúc, gửi bản lưu toàn bộ chat và biên bản về địa chỉ này.', ''],
  ]],
];
function viewKeys(main) {
  main.innerHTML = `<div class="ph"><div><h1>Khóa API</h1><p>Dán khóa vào ô tương ứng rồi bấm Lưu. Khóa được áp dụng ngay, không cần khởi động lại.</p></div>
    <div class="acts"><button class="btn" id="test">Kiểm tra khóa</button></div></div>
  <div class="note" id="kInfo" style="margin-bottom:16px">Đang tải…</div>
  <div class="stack" id="groups">${KEY_GROUPS.map(([g, keys]) => `<div class="card"><div class="card-h"><h2>${g}</h2></div>
    ${keys.map(([k, n, h, url]) => `<div class="key"><div class="nm"><b>${n}</b><small>${h}${url ? ` · <a href="${url}" ${url.startsWith('#') ? '' : 'target="_blank" rel="noopener noreferrer"'}>${url.startsWith('#') ? 'Xem hướng dẫn' : 'Lấy khóa ở đây'}</a>` : ''}</small></div>
      <span class="badge" data-s="${k}">Chưa có</span>
      <div class="in-row"><input class="in" type="password" data-k="${k}" autocomplete="off" spellcheck="false" placeholder="Dán ${n} vào đây">
        <button class="btn sm" type="button" data-show="${k}">Hiện</button><button class="btn sm primary" type="button" data-save="${k}">Lưu</button><button class="btn sm danger" type="button" data-clear="${k}">Xóa</button></div></div>`).join('')}</div>`).join('')}</div>
  <div class="card" id="testBox" style="margin-top:16px" hidden><div class="card-h"><h2>Kết quả kiểm tra</h2></div><div class="card-b" id="testRes"></div></div>`;
  const render = (s) => {
    for (const [k, v] of Object.entries(s.keys)) { const el = $(`[data-s="${k}"]`); if (!el) continue; el.textContent = v.set ? `Đã có ${v.hint}` : 'Chưa có'; el.className = `badge ${v.set ? 'ok' : ''}`; }
    $('#kInfo').innerHTML = `Đang dùng: dịch nhanh <b>${esc(PROV[s.translate.fast] || s.translate.fast)}</b> · dịch chuẩn <b>${esc(PROV[s.translate.quality] || s.translate.quality)}</b> · giọng đọc <b>${esc(PROV[s.tts] || 'giọng trình duyệt')}</b>.<br>
      ${s.storage === 'supabase' ? 'Khóa được mã hóa và lưu bền vững trên Supabase, không mất khi máy chủ khởi động lại.' : s.ephemeral ? '<b>Lưu ý:</b> máy chủ đang lưu khóa trên ổ đĩa tạm, khóa sẽ mất khi máy chủ khởi động lại.' : 'Khóa được lưu trong file .env trên máy chủ.'}`;
    $('#kInfo').className = `note ${s.ephemeral ? 'warn' : ''}`;
  };
  const load = () => api('/api/admin/keys').then(render).catch((e) => toast(e.message, 'bad'));
  load();
  $('#groups').onclick = async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.show) { const i = $(`[data-k="${b.dataset.show}"]`); i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'Hiện' : 'Ẩn'; return; }
    if (b.dataset.save) {
      const k = b.dataset.save, i = $(`[data-k="${k}"]`), v = i.value.trim();
      if (!v) return toast('Chưa dán khóa', 'bad');
      const r = await act(() => api('/api/admin/keys', { set: { [k]: v } }), 'Đã lưu và áp dụng'); if (r) { i.value = ''; render(r); }
      return;
    }
    if (b.dataset.clear) {
      const k = b.dataset.clear;
      if (!await confirmBox({ title: 'Xóa khóa này?', text: 'Tính năng dùng khóa này sẽ chuyển về phương án miễn phí hoặc ngừng hoạt động.', ok: 'Xóa khóa', danger: true })) return;
      const r = await act(() => api('/api/admin/keys', { clear: [k] }), 'Đã xóa khóa'); if (r) render(r);
    }
  };
  $('#groups').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.dataset.k) { e.preventDefault(); $(`[data-save="${e.target.dataset.k}"]`).click(); } });
  $('#test').onclick = async () => {
    $('#testBox').hidden = false; $('#testRes').textContent = 'Đang thử dịch và giọng đọc…';
    try {
      const r = await api('/api/admin/test', {});
      const line = (l, x) => `<dt>${l}</dt><dd>${x?.error ? `<span class="badge bad">Lỗi</span> ${esc(x.error)}` : x?.provider ? `<span class="badge ok">${esc(PROV[x.provider] || x.provider)} · ${x.ms} ms</span>${x.text ? ` <span class="hint">${esc(x.text)}</span>` : ''}` : '<span class="hint">Chưa có khóa (dùng giọng trình duyệt)</span>'}</dd>`;
      $('#testRes').innerHTML = `<dl class="sys-list">${line('Dịch nhanh', r.fast)}${line('Dịch chuẩn', r.quality)}${line('Giọng đọc AI', r.tts)}</dl>`;
    } catch (e) { $('#testRes').textContent = e.message; }
  };
}

// ================= Tài khoản =================
function viewAccount(main) {
  main.innerHTML = `<div class="ph"><div><h1>Tài khoản</h1><p>Thông tin đăng nhập trang quản trị.</p></div></div>
  <div class="grid2">
    <div class="card"><div class="card-h"><h2>Thông tin</h2></div><div class="card-b"><dl class="sys-list" id="acc"></dl>
      <div style="margin-top:16px"><button class="btn danger" id="out">Đăng xuất</button></div></div></div>
    <form class="card" id="chg"><div class="card-h"><h2>Đổi tên đăng nhập và mật khẩu</h2></div><div class="card-b">
      <label class="field"><span>Tên đăng nhập mới</span><input name="user" autocomplete="username" maxlength="32"><small>3–32 ký tự: chữ thường, số, dấu chấm, gạch dưới, gạch ngang.</small></label>
      <label class="field"><span>Mật khẩu hiện tại</span><input name="current" type="password" autocomplete="current-password" required></label>
      <label class="field"><span>Mật khẩu mới</span><input name="password" type="password" autocomplete="new-password" minlength="8" required><small>Ít nhất 8 ký tự, không dùng mật khẩu dễ đoán.</small></label>
      <label class="field"><span>Nhập lại mật khẩu mới</span><input name="password2" type="password" autocomplete="new-password" required></label>
      <button class="btn primary" type="submit">Lưu thay đổi</button></div></form>
  </div>`;
  api('/api/admin/me').then((m) => {
    $('#acc').innerHTML = `<dt>Tên đăng nhập</dt><dd>${esc(m.user)}</dd><dt>Truy cập từ</dt><dd>${m.local ? 'Máy chủ cục bộ' : 'Internet'}</dd><dt>Lưu trữ tài khoản</dt><dd>${m.storage === 'supabase' ? 'Supabase (bền vững)' : 'Ổ đĩa máy chủ'}</dd><dt>Phiên đăng nhập</dt><dd>7 ngày</dd>`;
    $('#chg').user.value = m.user;
  }).catch((e) => toast(e.message, 'bad'));
  $('#out').onclick = () => $('#logout').click();
  $('#chg').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (f.password.value !== f.password2.value) return toast('Hai lần nhập mật khẩu mới không khớp', 'bad');
    const r = await act(() => api('/api/admin/account', { user: f.user.value.trim(), current: f.current.value, password: f.password.value }), 'Đã đổi thông tin đăng nhập');
    if (r) { f.current.value = f.password.value = f.password2.value = ''; loadWho(); }
  };
}

// ================= Khởi động =================
function loadWho() { api('/api/admin/me').then((m) => { $('#who').innerHTML = `Đăng nhập: <b>${esc(m.user)}</b>`; }).catch(() => {}); }
loadWho();
route();
