'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let toastT;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 2200); }
async function api(path, opts) {
  const r = await fetch(path, opts);
  if (r.status === 401 || r.status === 403) { const j = await r.json().catch(() => ({})); if (j.error === 'mustChange') { location.href = '/admin/login?change=1'; return null; } location.href = '/admin/login?next=' + encodeURIComponent('/admin/dashboard'); return null; }
  return r;
}
async function jget(p) { const r = await api(p); return r ? r.json() : null; }

// ---- Điều hướng tab ----
$$('nav .tab').forEach((b) => b.onclick = () => {
  $$('nav .tab').forEach((x) => x.classList.toggle('active', x === b));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + b.dataset.view));
  if (b.dataset.view === 'stats') loadStats();
  if (b.dataset.view === 'limits') loadBlocks();
  if (b.dataset.view === 'settings') loadSettings();
});
$('#logout').onclick = async () => { await fetch('/api/admin/logout', { method: 'POST' }); location.href = '/admin/login'; };

// ---- Bảng điều khiển trực tiếp ----
const fmtDur = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h${String(m).padStart(2, '0')}` : `${m}′`; };
function clockTxt(endsAt, now) { if (!endsAt) return ''; const left = endsAt - now; if (left <= 0) return 'hết giờ'; const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000); return `còn ${m}:${String(s).padStart(2, '0')}`; }

async function loadLive() {
  const d = await jget('/api/admin/dashboard'); if (!d) return;
  $('#k-meetings').textContent = d.totals.meetings;
  $('#k-people').textContent = d.totals.people;
  $('#k-waiting').textContent = d.totals.waiting;
  $('#k-rooms').textContent = d.rooms;
  const list = $('#live-list');
  if (!d.meetings.length) { list.innerHTML = '<div class="empty">Hiện không có cuộc họp nào đang diễn ra.</div>'; return; }
  list.innerHTML = d.meetings.map((m) => {
    const warn = m.endsAt && m.endsAt - d.now <= 60000;
    const clk = m.endsAt ? `<span class="pill ${warn ? 'warn' : ''}">${esc(clockTxt(m.endsAt, d.now))}</span>` : '<span class="pill">không giới hạn</span>';
    const people = m.people.map((p) => `<span class="p">${esc(p.name)} <span class="r">${esc(p.lang)}${p.role === 'host' ? ' · chủ' : p.role === 'cohost' ? ' · đồng chủ' : ''}${p.inCall ? (p.mic ? ' 🎙' : '') + (p.cam ? ' 🎥' : '') + (p.screen ? ' 🖥' : '') : ''}</span></span>`).join('');
    return `<div class="mcard" data-id="${esc(m.id)}">
      <div class="row1">
        <span class="title">${esc(m.title || '(chưa đặt tên)')}</span>
        <span class="code">#${esc(m.id)}</span>
        <span class="pill live">${m.count} người</span>
        ${m.waiting ? `<span class="pill warn">${m.waiting} chờ duyệt</span>` : ''}
        ${m.locked ? '<span class="pill">đã khoá</span>' : ''}
        ${clk}
        <span class="pill">đã ${fmtDur(d.now - m.startedAt)}</span>
      </div>
      <div class="people">${people || '<span class="muted">—</span>'}</div>
      <div class="acts">
        <button class="btn sm" data-act="observe">👁 Theo dõi ngầm</button>
        <button class="btn sm" data-act="extend" data-min="15">+15′</button>
        <button class="btn sm" data-act="extend" data-min="30">+30′</button>
        <button class="btn sm" data-act="lock">${m.locked ? 'Mở khoá' : 'Khoá phòng'}</button>
        <button class="btn sm" data-act="end">Kết thúc</button>
      </div>
    </div>`;
  }).join('');
  list.querySelectorAll('.mcard').forEach((card) => {
    const id = card.dataset.id;
    card.querySelectorAll('[data-act]').forEach((b) => b.onclick = async () => {
      const act = b.dataset.act;
      if (act === 'observe') return openObserve(id, card.querySelector('.title').textContent);
      if (act === 'end' && !confirm('Kết thúc cuộc họp này cho mọi người?')) return;
      const body = act === 'extend' ? { min: Number(b.dataset.min) } : act === 'lock' ? { on: !b.textContent.includes('Mở') } : {};
      const r = await api(`/api/admin/meeting/${id}/${act === 'lock' ? 'lock' : act}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!r) return; const j = await r.json().catch(() => ({}));
      if (!r.ok) return toast(j.error || 'Lỗi');
      toast(act === 'extend' ? `Đã gia hạn +${b.dataset.min}′` : act === 'lock' ? (j.locked ? 'Đã khoá' : 'Đã mở khoá') : act === 'end' ? 'Đã kết thúc' : 'Đã cập nhật');
      loadLive();
    });
  });
}

// ---- Theo dõi ngầm (socket chỉ đọc) ----
let obsSocket = null, obsClockT = null, obsEndsAt = 0;
function openObserve(id, title) {
  $('#obs-title').textContent = 'Theo dõi: ' + title;
  $('#obs-chat').innerHTML = ''; $('#obs-people').innerHTML = '';
  $('#obs').classList.add('on');
  obsSocket = io({ transports: ['websocket', 'polling'] });
  obsSocket.on('connect', () => obsSocket.emit('admin-observe', { room: id }, (res) => {
    if (!res || res.error) { toast('Không theo dõi được: ' + (res?.error || '')); return closeObserve(); }
    obsEndsAt = res.meeting?.endsAt || 0;
    renderObsPeople(res.users || []);
    (res.messages || []).forEach(addObsMsg);
    tickObsClock();
    scrollObs();
  }));
  const refreshPeople = () => obsSocket.emit('admin-observe', { room: id }, (res) => { if (res && res.users) renderObsPeople(res.users); });
  obsSocket.on('chat', (m) => { if (!m.dm) { addObsMsg(m); scrollObs(); } });
  obsSocket.on('caption', (c) => { if (c.final) { addObsCap(c); scrollObs(); } });
  obsSocket.on('user-joined', refreshPeople);
  obsSocket.on('user-left', refreshPeople);
  obsSocket.on('user-updated', refreshPeople);
  obsSocket.on('meeting-clock', (c) => { obsEndsAt = c.endsAt || 0; tickObsClock(); });
  obsSocket.on('meeting-ended', () => { toast('Cuộc họp đã kết thúc'); closeObserve(); loadLive(); });
  obsClockT = setInterval(tickObsClock, 1000);
}
function tickObsClock() { $('#obs-clock').textContent = obsEndsAt ? clockTxt(obsEndsAt, Date.now()) : ''; }
function renderObsPeople(users) {
  $('#obs-count').textContent = users.length + ' người';
  $('#obs-people').innerHTML = users.map((u) => `<div style="margin-bottom:6px">${esc(u.name)} <span class="muted" style="font-size:11px">${esc(u.lang)}${u.role === 'host' ? ' · chủ' : u.role === 'cohost' ? ' · đồng chủ' : ''}</span></div>`).join('') || '<span class="muted">—</span>';
}
const tm = (ts) => new Date(ts).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
function addObsMsg(m) {
  if (m.type === 'system') { $('#obs-chat').insertAdjacentHTML('beforeend', `<div class="obs-msg muted" style="font-size:12px">${esc(m.name || '')} ${m.kind === 'join' ? 'vào phòng' : m.kind === 'leave' ? 'rời phòng' : ''}<span class="tm">${tm(m.ts)}</span></div>`); return; }
  const body = m.deleted ? '<i class="muted">(đã xoá)</i>' : m.type === 'file' ? `📎 ${esc(m.file?.name || 'tệp')}` : esc(m.text || '');
  $('#obs-chat').insertAdjacentHTML('beforeend', `<div class="obs-msg"><span class="nm" style="color:${esc(m.color || '#444')}">${esc(m.name)}</span><span class="tm">${tm(m.ts)}</span><div>${body}</div></div>`);
}
function addObsCap(c) { $('#obs-chat').insertAdjacentHTML('beforeend', `<div class="obs-msg obs-cap">🎙 <span class="nm">${esc(c.name)}</span>: ${esc(c.text)}<span class="tm">${tm(Date.now())}</span></div>`); }
function scrollObs() { const el = $('#obs-chat'); el.scrollTop = el.scrollHeight; }
function closeObserve() {
  $('#obs').classList.remove('on');
  clearInterval(obsClockT); obsClockT = null;
  if (obsSocket) { obsSocket.emit('admin-observe-stop'); obsSocket.disconnect(); obsSocket = null; }
}
$('#obs-close').onclick = closeObserve;
$('#obs').onclick = (e) => { if (e.target.id === 'obs') closeObserve(); };

// ---- Thống kê ----
async function loadStats() {
  const d = await jget('/api/admin/stats?days=30'); if (!d) return;
  $('#s-meetings').textContent = d.sum.meetings;
  $('#s-minutes').textContent = d.sum.minutes;
  $('#s-mail').textContent = d.sum.mail;
  $('#s-archived').textContent = d.sum.archived;
  const max = Math.max(1, ...d.series.map((x) => x.meetings));
  $('#s-bars').innerHTML = d.series.map((x) => `<div class="b" style="height:${Math.round((x.meetings / max) * 100)}%" title="${x.date}: ${x.meetings} cuộc họp"><span>${x.date.slice(5)}</span></div>`).join('') || '<div class="muted">Chưa có dữ liệu.</div>';
}

// ---- Chặn & giới hạn ----
async function loadBlocks() {
  const list = await jget('/api/admin/blocks'); if (!list) return;
  const typeLabel = { name: 'Tên', device: 'Thiết bị', ip: 'IP' };
  $('#bl-list').innerHTML = list.length ? list.map((x) => `<div class="mcard" style="display:flex;align-items:center;gap:10px">
    <span class="pill">${typeLabel[x.type] || x.type}</span>
    <b>${esc(x.value)}</b>
    ${x.note ? `<span class="muted">${esc(x.note)}</span>` : ''}
    <button class="btn sm" style="margin-left:auto" data-t="${esc(x.type)}" data-v="${esc(x.value)}">Bỏ chặn</button>
  </div>`).join('') : '<div class="empty">Chưa chặn ai.</div>';
  $$('#bl-list [data-v]').forEach((b) => b.onclick = async () => {
    await api('/api/admin/blocks/remove', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type: b.dataset.t, value: b.dataset.v }) });
    loadBlocks();
  });
}
$('#bl-add').onclick = async () => {
  const type = $('#bl-type').value, value = $('#bl-value').value.trim(), note = $('#bl-note').value.trim();
  if (!value) return toast('Nhập giá trị cần chặn');
  const r = await api('/api/admin/blocks', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ type, value, note }) });
  if (!r) return; if (!r.ok) { const j = await r.json().catch(() => ({})); return toast(j.error || 'Lỗi'); }
  $('#bl-value').value = ''; $('#bl-note').value = ''; toast('Đã thêm'); loadBlocks();
};

// ---- Cài đặt ----
async function loadSettings() {
  const s = await jget('/api/admin/settings'); if (!s) return;
  $('#durationMin').value = s.durationMin; $('#warnMin').value = s.warnMin;
  $('#maxPerRoom').value = s.maxPerRoom; $('#maxRooms').value = s.maxRooms;
  $('#notifyEmail').value = s.notifyEmail || '';
  $('#n-start').checked = s.notify.start; $('#n-end').checked = s.notify.end; $('#n-timeout').checked = s.notify.timeout;
  $('#n-kick').checked = s.notify.kick; $('#n-blocked').checked = s.notify.blocked;
  $('#mailState').textContent = s.mail ? 'Email đã sẵn sàng (có cấu hình gửi thư).' : 'Chưa cấu hình gửi email — vào trang Khóa API để thiết lập Gmail Script.';
  $('#mailState').style.color = s.mail ? '#15803d' : '#b42318';
}
$('#settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = {
    durationMin: +$('#durationMin').value, warnMin: +$('#warnMin').value,
    maxPerRoom: +$('#maxPerRoom').value, maxRooms: +$('#maxRooms').value,
    notifyEmail: $('#notifyEmail').value.trim(),
    notify: { start: $('#n-start').checked, end: $('#n-end').checked, timeout: $('#n-timeout').checked, kick: $('#n-kick').checked, blocked: $('#n-blocked').checked },
  };
  const r = await api('/api/admin/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r) return; if (!r.ok) { const j = await r.json().catch(() => ({})); return toast(j.error || 'Lỗi'); }
  toast('Đã lưu cài đặt'); loadSettings();
});

// ---- Khởi động ----
jget('/api/admin/me').then((j) => { if (j) $('#who').textContent = j.user + (j.storage === 'supabase' ? ' · Supabase' : ''); });
loadLive();
setInterval(() => { if ($('#view-live').classList.contains('active') && !$('#obs').classList.contains('on')) loadLive(); }, 5000);
