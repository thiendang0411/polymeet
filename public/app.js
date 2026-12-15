/* PolyMeet client — họp & chat quốc tế, dịch realtime, giọng đọc AI */
(() => {
  'use strict';

  // ================= helpers =================
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const h = (tag, props = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // ================= icons =================
  const ICONS = {
    attach: '<path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4"/>',
    micOff: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v1a7 7 0 0 1-14 0v-1M12 18v4M2 2l20 20"/>',
    send: '<path d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z"/>',
    panel: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M15 3v18"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    video: '<path d="m22 8-6 4 6 4V8z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    videoOff: '<path d="m22 8-6 4 6 4V8z"/><rect x="2" y="6" width="14" height="12" rx="2"/><path d="M2 2l20 20"/>',
    screen: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    captions: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M7 15h4M15 15h2M7 11h2M13 11h4"/>',
    speaker: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14"/>',
    hand: '<path d="M18 11V6a2 2 0 0 0-4 0v5M14 10V4a2 2 0 0 0-4 0v6M10 10.5V6a2 2 0 0 0-4 0v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.9-5.9-2.3l-3.6-3.6a2 2 0 0 1 2.8-2.8L7 15"/>',
    smile: '<circle cx="12" cy="12" r="10"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
    expand: '<path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/>',
    phoneOff: '<path d="M10.7 13.3a16 16 0 0 0 3.4 2.6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.5 2.7.6a2 2 0 0 1 1.8 2v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 3.1 4.2 2 2 0 0 1 5.1 2h3a2 2 0 0 1 2 1.7c.1.9.3 1.8.6 2.7a2 2 0 0 1-.4 2.1L9 9.8M22 2 2 22"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    globe: '<circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20"/>',
    clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    pin: '<path d="M12 17v5M9 10.8V5h6v5.8l2.7 2.7a1 1 0 0 1-.7 1.7H7a1 1 0 0 1-.7-1.7z"/><path d="M8 2h8"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3"/>',
    more: '<circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    crown: '<path d="m2 7 4 10h12l4-10-5 4-5-7-5 7z"/>',
    full: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    pip: '<rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
    userX: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 8 5 5M22 8l-5 5"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;
  const setIcon = (el, n) => { if (el) el.innerHTML = icon(n); };
  const ic = (n) => h('span', { class: 'ico', html: icon(n) });
  $$('[data-i]').forEach((el) => setIcon(el, el.dataset.i));

  // ================= languages & i18n =================
  const LANGS = [
    ['en', 'English', 'English'], ['vi', 'Tiếng Việt', 'Vietnamese'], ['zh', '中文（简体）', 'Chinese'], ['ja', '日本語', 'Japanese'],
    ['ko', '한국어', 'Korean'], ['th', 'ไทย', 'Thai'], ['id', 'Bahasa Indonesia', 'Indonesian'], ['ms', 'Bahasa Melayu', 'Malay'],
    ['fr', 'Français', 'French'], ['de', 'Deutsch', 'German'], ['es', 'Español', 'Spanish'], ['pt', 'Português', 'Portuguese'],
    ['it', 'Italiano', 'Italian'], ['ru', 'Русский', 'Russian'], ['ar', 'العربية', 'Arabic'], ['hi', 'हिन्दी', 'Hindi'],
    ['km', 'ខ្មែរ', 'Khmer'], ['lo', 'ລາວ', 'Lao'],
  ];
  const NATIVE = Object.fromEntries(LANGS.map(([c, n]) => [c, n]));
  const BCP47 = {
    vi: 'vi-VN', en: 'en-US', zh: 'zh-CN', ja: 'ja-JP', ko: 'ko-KR', fr: 'fr-FR', de: 'de-DE', es: 'es-ES', th: 'th-TH',
    id: 'id-ID', ru: 'ru-RU', pt: 'pt-BR', it: 'it-IT', ar: 'ar-SA', hi: 'hi-IN', ms: 'ms-MY', km: 'km-KH', lo: 'lo-LA',
  };
  let EN = {}, DICT = {};
  const t = (k, vars) => {
    let s = DICT[k] ?? EN[k] ?? k;
    if (vars) for (const [a, b] of Object.entries(vars)) s = s.split(`{${a}}`).join(b);
    return s;
  };
  function applyI18n(root = document) {
    $$('[data-t]', root).forEach((el) => { el.textContent = t(el.dataset.t); });
    $$('[data-tp]', root).forEach((el) => { el.placeholder = t(el.dataset.tp); });
    $$('[data-tt]', root).forEach((el) => { el.title = t(el.dataset.tt); el.setAttribute('aria-label', el.title); });
    $$('.cur-lang').forEach((el) => { el.textContent = NATIVE[S.lang]; });
  }
  async function loadLang(lang) {
    if (!EN['home.title']) EN = await fetch('/api/i18n/en').then((r) => r.json());
    if (lang === 'en') DICT = EN;
    else {
      const slow = setTimeout(() => toast(t('toast.loadingLang'), { ms: 8000 }), 600);
      try { DICT = await fetch(`/api/i18n/${lang}`).then((r) => r.json()); } catch { DICT = EN; }
      clearTimeout(slow);
    }
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    applyI18n();
  }

  // ================= state =================
  const PREFS_DEFAULT = { tts: true, voice: 'auto', origVol: 20, rate: 100, showOrig: true, subSize: 'm' };
  const S = {
    cfg: null, roomId: null, roomInfo: null, room: null, me: null, session: null,
    name: localStorage.getItem('pm_name') || '',
    lang: localStorage.getItem('pm_lang') || '',
    hostKey: null, guestToken: null,
    users: new Map(), peers: new Map(), msgs: new Map(), lobby: [], seenLobby: new Set(),
    inCall: false, micOn: false, camOn: false, screenOn: false, sttOn: true, handOn: false, micLocked: false,
    micTrack: null, camTrack: null, screenTrack: null,
    joined: false, replyTo: null, lastMsg: null, spotlight: null, wasPresenting: null,
    caps: new Map(), transcript: [],
    prefs: { ...PREFS_DEFAULT, ...JSON.parse(localStorage.getItem('pm_prefs') || '{}') },
  };
  const savePrefs = () => localStorage.setItem('pm_prefs', JSON.stringify(S.prefs));
  const isMod = (u) => u && (u.role === 'host' || u.role === 'cohost');
  const amMod = () => isMod(S.me);
  const socket = io({ autoConnect: true });

  // ================= toast & ui utils =================
  function toast(msg, { ms = 3000, actions = [] } = {}) {
    const el = h('div', { class: 'toast' }, h('span', {}, msg), ...actions.map(([label, fn, cls]) => h('button', { class: `btn sm ${cls || ''}`, onclick: () => { fn(); close(); } }, label)));
    $('#toasts').append(el);
    while ($('#toasts').children.length > 4) $('#toasts').firstElementChild.remove();
    const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 300); };
    setTimeout(close, ms);
    return close;
  }
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString(BCP47[S.lang] || S.lang, { hour: '2-digit', minute: '2-digit' });
  const dayKey = (ts) => new Date(ts).toDateString();
  const fmtDay = (ts) => {
    const d = new Date(ts), now = new Date();
    if (d.toDateString() === now.toDateString()) return t('day.today');
    if (d.toDateString() === new Date(now - 864e5).toDateString()) return t('day.yesterday');
    return d.toLocaleDateString(BCP47[S.lang] || S.lang, { weekday: 'long', day: 'numeric', month: 'numeric' });
  };
  const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
  const initials = (n) => { const w = (n || '').match(/[\p{L}\p{N}]+/gu) || ['?']; return [...w[0]][0].toUpperCase(); };
  const avatar = (u, cls = '') => h('span', { class: `av ${cls}`, style: `background:${u.color || '#64748b'}` }, initials(u.name));
  function show(id) {
    $$('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== id));
    const el = $(`#${id}`); el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
  }
  function notice(titleKey, textKey, vars) {
    $('#noticeTitle').textContent = t(titleKey, vars);
    $('#noticeText').textContent = t(textKey, vars);
    show('notice');
  }
  $('#noticeBtn').onclick = () => { location.href = '/'; };

  // ================= boot =================
  async function boot() {
    S.cfg = await fetch('/api/config').then((r) => r.json());
    if (!S.lang) {
      const nav = (navigator.languages || [navigator.language || 'en']).map((l) => l.slice(0, 2));
      S.lang = nav.find((l) => NATIVE[l]) || 'en';
    }
    await loadLang(S.lang);
    const m = location.pathname.match(/^\/r\/([a-z0-9-]{4,40})$/);
    if (m) {
      S.roomId = m[1];
      S.hostKey = localStorage.getItem(`pm_host_${S.roomId}`);
      S.guestToken = localStorage.getItem(`pm_guest_${S.roomId}`);
      const info = await fetch(`/api/rooms/${S.roomId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!info) return notice('err.notfoundTitle', 'err.notfound');
      S.roomInfo = info;
      // Khách mới: luôn hỏi ngôn ngữ trước tiên. Chủ phòng / khách đã được duyệt quay lại: vào thẳng.
      if ((S.hostKey || S.guestToken) && localStorage.getItem('pm_lang')) openPrejoin(); else pickLang(openPrejoin);
    } else if (!localStorage.getItem('pm_lang')) pickLang(() => show('home'));
    else show('home');
  }

  // ================= language picker =================
  let afterPick = null;
  function pickLang(next) {
    afterPick = next;
    $('#langRoom').classList.toggle('hidden', !S.roomInfo || S.joined);
    if (S.roomInfo) $('#langRoom').textContent = `PolyMeet · ${S.roomInfo.title || S.roomId}`;
    renderLangGrid('');
    $('#langSearch').value = '';
    show('langScreen');
    setTimeout(() => $('#langSearch').focus(), 100);
  }
  function renderLangGrid(q) {
    q = q.toLowerCase();
    $('#langGrid').replaceChildren(...LANGS.filter(([c, n, e]) => !q || `${c} ${n} ${e}`.toLowerCase().includes(q)).map(([c, n, e], i) =>
      h('button', { class: `lang-opt${c === S.lang ? ' sel' : ''}`, style: `animation-delay:${i * 18}ms`, onclick: () => chooseLang(c) }, h('b', {}, n), h('small', {}, e))));
  }
  $('#langSearch').addEventListener('input', (e) => renderLangGrid(e.target.value));
  async function chooseLang(code) {
    S.lang = code;
    localStorage.setItem('pm_lang', code);
    await loadLang(code);
    if (S.joined) {
      socket.emit('update-me', { lang: code });
      rerenderAll();
      if (S.inCall) restartStt();
    }
    const fn = afterPick; afterPick = null;
    fn ? fn() : show(S.joined ? 'app' : 'home');
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action=pick-lang]');
    if (!b) return;
    const cur = $$('.screen').find((s) => !s.classList.contains('hidden'))?.id;
    closeModal();
    pickLang(() => show(cur || 'home'));
  });

  // ================= home & prejoin =================
  $('#btnCreate').onclick = async () => {
    const { id, hostKey } = await fetch('/api/rooms', { method: 'POST' }).then((r) => r.json());
    localStorage.setItem(`pm_host_${id}`, hostKey);
    history.pushState({}, '', `/r/${id}`);
    Object.assign(S, { roomId: id, hostKey, guestToken: null, roomInfo: { id, title: '' } });
    openPrejoin();
  };
  $('#joinForm').onsubmit = (e) => {
    e.preventDefault();
    const v = $('#joinCode').value.trim().toLowerCase();
    const code = (v.match(/\/r\/([a-z0-9-]+)/) || [, v])[1];
    if (!/^[a-z0-9-]{4,40}$/.test(code)) return toast(t('err.badCode'));
    location.href = `/r/${code}`;
  };
  function openPrejoin() {
    $('#pjTitle').textContent = S.roomInfo?.title || S.roomId;
    $('#pjHost').classList.toggle('hidden', !S.hostKey);
    $('#pjName').value = S.name;
    show('prejoin');
    setTimeout(() => $('#pjName').focus(), 80);
  }
  $('#prejoinForm').onsubmit = (e) => {
    e.preventDefault();
    S.name = $('#pjName').value.trim();
    localStorage.setItem('pm_name', S.name);
    connect();
  };

  // ================= join / lobby =================
  function connect() {
    socket.emit('join', { room: S.roomId, name: S.name, lang: S.lang, hostKey: S.hostKey, guestToken: S.guestToken }, (res) => {
      if (res.error === 'notfound') return notice('err.notfoundTitle', 'err.notfound');
      if (res.error === 'locked') return notice('err.lockedTitle', 'err.locked');
      if (res.error === 'banned') return notice('err.kickedTitle', 'err.banned');
      if (res.error) return toast(res.error);
      if (res.waiting) { $('#waitRoom').textContent = res.title || S.roomId; show('lobbyScreen'); return; }
      enterApp(res);
    });
  }
  $('#btnCancelKnock').onclick = () => { socket.emit('cancel-knock'); show('prejoin'); };
  socket.on('admitted', ({ token }) => {
    S.guestToken = token; localStorage.setItem(`pm_guest_${S.roomId}`, token);
    toast(t('wait.admitted'));
    connect();
  });
  socket.on('denied', () => notice('err.deniedTitle', 'err.denied'));
  socket.on('kicked', ({ by }) => { S.joined = false; teardownCall(false); notice('err.kickedTitle', 'err.kicked', { by }); });
  socket.on('connect', () => { if (S.joined) connect(); });
  socket.on('disconnect', (reason) => { if (S.joined && reason !== 'io server disconnect') toast(t('toast.reconnecting'), { ms: 5000 }); });

  function enterApp(res) {
    const wasInCall = S.inCall;
    teardownCall(false);
    S.users.clear(); S.msgs.clear(); S.lastMsg = null; S.caps.clear();
    $('#messages').innerHTML = '';
    S.me = res.self; S.session = res.session; S.room = res.room; S.joined = true;
    if (res.guestToken) { S.guestToken = res.guestToken; localStorage.setItem(`pm_guest_${S.roomId}`, res.guestToken); }
    for (const u of res.users) S.users.set(u.id, u);
    S.lobby = res.lobby || [];
    S.lobby.forEach((w) => S.seenLobby.add(w.id));
    show('app');
    if (innerWidth <= 1200) $('#app').classList.add('no-panel');
    $('#roomCode').textContent = `#${S.roomId}`;
    applyMe();
    res.messages.forEach(renderMsg);
    scrollMsgs();
    renderRoom(); renderPeople(); renderPins(); renderFiles(); renderCallCard(); renderLobby();
    selectTab($('.seg button.active')?.dataset.tab || 'pins', false);
    if (wasInCall) joinCall();
  }
  function applyMe() {
    document.body.classList.toggle('is-mod', amMod());
    $('#meName').textContent = S.me.name;
    $('#meAvatar').style.background = S.me.color; $('#meAvatar').textContent = initials(S.me.name);
    $('#roleBadge').classList.toggle('hidden', !amMod());
    $('#roleBadge').textContent = S.me.role === 'host' ? t('role.host') : t('role.cohost');
    $('#roomTitle').disabled = !amMod();
  }
  function rerenderAll() {
    applyI18n(); applyMe(); renderRoom(); renderPeople(); renderCallCard(); renderLobby(); renderPins(); renderFiles();
    for (const m of S.msgs.values()) refreshMsg(m);
    $$('#messages .day').forEach((d) => { if (d.dataset.ts) d.textContent = fmtDay(+d.dataset.ts); });
    updateStage(); applyVolumes();
  }

  // ================= room & settings =================
  function renderRoom() {
    const title = S.room?.title || '';
    if (document.activeElement !== $('#roomTitle')) $('#roomTitle').value = title;
    $('#chatTitle').textContent = title || t('room.untitled');
    document.title = `${title || t('room.untitled')} · PolyMeet`;
  }
  $('#roomTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#roomTitle').addEventListener('change', (e) => socket.emit('room-settings', { title: e.target.value }));
  socket.on('room', (room) => {
    const before = S.room?.settings || {};
    S.room = room; renderRoom(); fillSettings();
    if (room.by !== S.me?.name) {
      if (room.changed.includes('locked')) toast(t(room.settings.locked ? 'note.locked' : 'note.unlocked', { by: room.by }));
      if (room.changed.includes('allowShare') && !room.settings.allowShare && before.allowShare) toast(t('note.shareOff', { by: room.by }));
    }
  });

  function openSettings() { fillSettings(); $('#settings').classList.remove('hidden'); }
  function closeModal() { $('#settings').classList.add('hidden'); }
  $('#btnSettings').onclick = openSettings;
  $('#settings').addEventListener('click', (e) => { if (e.target.id === 'settings' || e.target.closest('[data-close]')) closeModal(); });
  function fillSettings() {
    const p = S.prefs;
    $('#setTts').checked = p.tts; $('#setVoice').value = p.voice; $('#setOrigVol').value = p.origVol;
    $('#setRate').value = p.rate; $('#setShowOrig').checked = p.showOrig; $('#setSubSize').value = p.subSize;
    const s = S.room?.settings || {};
    $('#setLobby').checked = !!s.lobby; $('#setLock').checked = !!s.locked;
    $('#setUnmute').checked = !!s.allowUnmute; $('#setShare').checked = !!s.allowShare;
    if (document.activeElement !== $('#setContext')) $('#setContext').value = s.context || '';
    const tr = S.cfg.translate;
    $('#adminLink').classList.toggle('hidden', !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
    $('#engineInfo').textContent = t('set.engine', { fast: tr.fast, quality: tr.quality, tts: S.cfg.tts || t('set.browserVoice') });
  }
  const onPref = (id, key, conv = (x) => x) => $(id).addEventListener('change', (e) => {
    S.prefs[key] = conv(e.target.type === 'checkbox' ? e.target.checked : e.target.value); savePrefs(); applyPrefs();
  });
  onPref('#setTts', 'tts'); onPref('#setVoice', 'voice'); onPref('#setOrigVol', 'origVol', Number);
  onPref('#setRate', 'rate', Number); onPref('#setShowOrig', 'showOrig'); onPref('#setSubSize', 'subSize');
  $('#setOrigVol').addEventListener('input', (e) => { S.prefs.origVol = +e.target.value; applyVolumes(); });
  function applyPrefs() {
    document.body.classList.toggle('hide-orig', !S.prefs.showOrig);
    $('#transcript').classList.toggle('no-orig', !S.prefs.showOrig);
    $('#notesOrig').checked = S.prefs.showOrig;
    document.body.classList.remove('sub-s', 'sub-m', 'sub-l'); document.body.classList.add(`sub-${S.prefs.subSize}`);
    if (!S.prefs.tts) stopSpeech();
    refreshControls(); applyVolumes();
  }
  const hostSet = (id, key) => $(id).addEventListener('change', (e) => socket.emit('room-settings', { [key]: e.target.checked }));
  hostSet('#setLobby', 'lobby'); hostSet('#setLock', 'locked'); hostSet('#setUnmute', 'allowUnmute'); hostSet('#setShare', 'allowShare');
  $('#btnSaveContext').onclick = () => { socket.emit('room-settings', { context: $('#setContext').value }); toast(t('toast.saved')); };
  $('#btnEndAll').onclick = () => { if (confirm(t('confirm.endAll'))) { socket.emit('mod', { action: 'endCall' }); closeModal(); } };
  $('#notesOrig').onchange = (e) => { S.prefs.showOrig = e.target.checked; savePrefs(); applyPrefs(); };

  // ================= lobby (host) =================
  const knockToasts = new Map();
  socket.on('lobby', (list) => {
    S.lobby = list;
    // người đã được duyệt / từ chối / rời đi: đóng thông báo gõ cửa của họ
    for (const [id, close] of knockToasts) if (!list.some((w) => w.id === id)) { close(); knockToasts.delete(id); }
    for (const w of list) {
      if (S.seenLobby.has(w.id)) continue;
      S.seenLobby.add(w.id);
      knockToasts.set(w.id, toast(t('lobby.knock', { name: w.name, lang: NATIVE[w.lang] || w.lang }), {
        ms: 12000,
        actions: [[t('lobby.admit'), () => socket.emit('mod', { action: 'admit', target: w.id }), 'accent'], [t('lobby.deny'), () => socket.emit('mod', { action: 'deny', target: w.id })]],
      }));
      beep();
    }
    renderLobby();
  });
  function renderLobby() {
    const show = amMod() && S.lobby.length > 0;
    $('#lobbyCard').classList.toggle('hidden', !show);
    $('#lobbyCount').textContent = S.lobby.length;
    $('#lobbyList').replaceChildren(...S.lobby.map((w) => h('li', {},
      avatar({ name: w.name, color: '#64748b' }, 'sm'),
      h('span', { class: 'nm' }, w.name, h('small', {}, NATIVE[w.lang] || w.lang)),
      h('button', { class: 'yes', title: t('lobby.admit'), html: icon('check'), onclick: () => socket.emit('mod', { action: 'admit', target: w.id }) }),
      h('button', { class: 'no', title: t('lobby.deny'), html: icon('x'), onclick: () => socket.emit('mod', { action: 'deny', target: w.id }) }),
    )));
  }
  $('#btnAdmitAll').onclick = () => socket.emit('mod', { action: 'admit', target: '*' });
  function beep() {
    try {
      audioCtx ||= new AudioContext();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = 880; g.gain.setValueAtTime(0.08, audioCtx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
      o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.35);
    } catch { /* */ }
  }

  // ================= people =================
  socket.on('user-joined', (u) => { S.users.set(u.id, u); renderPeople(); renderCallCard(); });
  socket.on('user-left', ({ id }) => { removeTile(id); S.users.delete(id); renderPeople(); renderCallCard(); updateStage(); });
  socket.on('user-updated', (u) => {
    const old = S.users.get(u.id);
    S.users.set(u.id, u);
    if (u.id === S.me?.id) { const roleChanged = S.me.role !== u.role; S.me = u; if (roleChanged) { applyMe(); renderLobby(); toast(t(isMod(u) ? 'note.madeCohost' : 'note.removedCohost')); } }
    if (S.inCall && u.id !== S.me.id) { if (u.inCall) addTile(u.id); else removeTile(u.id); }
    if (old && !old.inCall && u.inCall && u.id !== S.me.id && !S.inCall) toast(t('call.someoneJoined', { name: u.name }), { actions: [[t('call.join'), joinCall, 'accent']] });
    if (old && !old.hand && u.hand && u.id !== S.me.id) toast(t('call.handRaised', { name: u.name }));
    updateTile(u.id); renderPeople(); renderCallCard(); updateStage(); applyVolumes();
  });
  socket.on('note', ({ kind, name, by }) => { if (kind === 'kicked') toast(t('note.kicked', { name, by })); });

  function renderPeople() {
    const ul = $('#people'); ul.innerHTML = '';
    const rank = (u) => (u.role === 'host' ? 0 : u.role === 'cohost' ? 1 : 2);
    const list = [...S.users.values()].sort((a, b) => rank(a) - rank(b) || (b.inCall - a.inCall) || a.joinedAt - b.joinedAt);
    for (const u of list) {
      const st = h('span', { class: 'st' });
      if (u.hand) st.append('✋');
      if (u.inCall) {
        st.append(h('span', { class: u.mic ? 'ic-ok' : 'ic-off', html: icon(u.mic ? 'mic' : 'micOff') }));
        if (u.screen) st.append(h('span', { class: 'ic-ok', html: icon('screen') }));
      }
      const li = h('li', {},
        avatar(u),
        h('span', { class: 'nm' }, u.id === S.me?.id ? `${u.name} (${t('people.you')})` : u.name,
          isMod(u) ? h('span', { class: 'tag-role' }, u.role === 'host' ? t('role.host') : t('role.cohost')) : null,
          h('small', {}, NATIVE[u.lang] || u.lang)),
        st,
        u.id !== S.me?.id ? h('button', { class: 'icon-btn sm more', html: icon('more'), onclick: (e) => openUserMenu(u, e.currentTarget) }) : null,
      );
      ul.append(li);
    }
    $('#peopleCount').textContent = S.users.size;
    const langs = [...new Set([...S.users.values()].map((u) => u.lang))];
    $('#langChips').replaceChildren(...langs.map((l) => h('span', { class: l === S.lang ? 'mine' : '' }, NATIVE[l] || l)));
  }

  // menu thao tác với thành viên
  function openUserMenu(u, anchor) {
    const items = [[icon('at'), t('menu.mention'), () => { $('#chatInput').value += `@${u.name} `; $('#chatInput').focus(); }]];
    if (amMod() && u.role !== 'host') {
      items.push('hr');
      if (u.inCall && u.mic) items.push([icon('micOff'), t('menu.mute'), () => mod('mute', u.id)]);
      if (S.room?.settings && !S.room.settings.allowUnmute) items.push([icon('mic'), t('menu.allowUnmute'), () => mod('unlockMic', u.id)]);
      if (u.cam) items.push([icon('videoOff'), t('menu.stopCam'), () => mod('stopCam', u.id)]);
      if (u.screen) items.push([icon('screen'), t('menu.stopScreen'), () => mod('stopScreen', u.id)]);
      if (u.hand) items.push([icon('hand'), t('menu.lowerHand'), () => mod('lowerHand', u.id)]);
      if (S.me.role === 'host') items.push([icon('crown'), t(u.role === 'cohost' ? 'menu.removeCohost' : 'menu.makeCohost'), () => mod('cohost', u.id, u.role !== 'cohost')]);
      if (S.me.role === 'host' || u.role !== 'cohost') {
        items.push('hr');
        items.push([icon('userX'), t('menu.kick'), () => { if (confirm(t('confirm.kick', { name: u.name }))) mod('kick', u.id); }, 'bad']);
      }
    }
    const m = $('#menu');
    m.replaceChildren(...items.map((it) => (it === 'hr' ? h('hr') : h('button', { class: it[3] || '', onclick: () => { closeMenu(); it[2](); } }, h('span', { html: it[0] }), it[1]))));
    m.classList.remove('hidden');
    const r = anchor.getBoundingClientRect();
    const top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 10);
    m.style.top = `${Math.max(10, top)}px`;
    m.style.left = `${Math.min(r.left, innerWidth - m.offsetWidth - 10)}px`;
  }
  const closeMenu = () => $('#menu').classList.add('hidden');
  document.addEventListener('mousedown', (e) => { if (!e.target.closest('#menu') && !e.target.closest('.more')) closeMenu(); });
  const mod = (action, target, value) => socket.emit('mod', { action, target, value });
  $('#btnMuteAll').onclick = () => { mod('muteAll'); toast(t('toast.mutedAll')); };

  // ================= sidebar / panel =================
  function renderCallCard() {
    const inCall = [...S.users.values()].filter((u) => u.inCall);
    const live = inCall.length > 0;
    $('#callCard').classList.toggle('live', live);
    $('#callStatus').textContent = S.inCall ? t('call.youIn') : live ? t('call.live', { n: inCall.length }) : t('call.none');
    $('#callSub').textContent = live ? inCall.map((u) => u.name).join(', ') : t('call.sub');
    $('#callAvatars').replaceChildren(...inCall.slice(0, 6).map((u) => avatar(u, 'sm')));
    const label = S.inCall ? t('call.open') : live ? t('call.join') : t('call.start');
    $('#btnCall').textContent = label; $('#btnCallPanel').textContent = label;
    $('#btnCall').classList.toggle('accent', live);
    $('#callTopLabel').textContent = S.inCall ? t('call.inShort') : live ? t('call.join') : t('call.short');
  }
  $('#btnInvite').onclick = async () => {
    const url = `${location.origin}/r/${S.roomId}`;
    try { await navigator.clipboard.writeText(url); toast(t('toast.copied')); } catch { prompt(t('room.invite'), url); }
  };
  $('#btnLeaveRoom').onclick = () => { if (confirm(t('confirm.leaveRoom'))) { teardownCall(true); S.joined = false; socket.disconnect(); location.href = '/'; } };
  $('#btnMenu').onclick = () => { $('#sidebar').classList.add('open'); $('#scrim').classList.remove('hidden'); };
  $('#scrim').onclick = () => { $('#sidebar').classList.remove('open'); $('#scrim').classList.add('hidden'); };

  const TABS = ['call', 'pins', 'files', 'notes'];
  function selectTab(tab, animate = true) {
    const i = Math.max(0, TABS.indexOf(tab));
    $$('#seg button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const track = $('#track');
    if (!animate) track.style.transition = 'none';
    const rtl = document.documentElement.dir === 'rtl' ? 1 : -1;
    track.style.transform = `translateX(${rtl * i * 25}%)`;
    $('.seg-ind').style.transform = `translateX(${-rtl * i * 100}%)`;
    $$('.pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === tab));
    if (!animate) requestAnimationFrame(() => (track.style.transition = ''));
  }
  $$('#seg button').forEach((b) => (b.onclick = () => selectTab(b.dataset.tab)));
  function openPanel(tab) { $('#app').classList.remove('no-panel'); if (tab) selectTab(tab); }
  $('#closePanel').onclick = () => $('#app').classList.add('no-panel');
  $('#btnPanel').onclick = () => ($('#app').classList.contains('no-panel') ? openPanel() : $('#app').classList.add('no-panel'));

  // ================= chat =================
  const QUICK = ['👍', '❤️', '😂', '🎉'];
  const translating = new Set();
  const displayText = (m) => (!m.text ? '' : m.lang === S.lang ? m.text : m.translations?.[S.lang]);
  const isMine = (m) => !!S.me && (m.uid ? m.uid === S.me.uid : m.from === S.me.id);
  const isMention = (m) => m.text && S.me && !isMine(m) && m.text.toLowerCase().includes('@' + S.me.name.toLowerCase());

  function renderMsg(m) {
    S.msgs.set(m.id, m);
    const prev = S.lastMsg;
    if (!prev || dayKey(prev.ts) !== dayKey(m.ts)) $('#messages').append(h('div', { class: 'day', 'data-ts': m.ts }, fmtDay(m.ts)));
    S.lastMsg = m;
    if (m.type === 'system') {
      const last = $('#messages').lastElementChild;
      const line = `${m.name} ${t(m.kind === 'join' ? 'sys.joined' : 'sys.left')} · ${fmtTime(m.ts)}`;
      if (last?.classList.contains('sys')) { last.dataset.n = Number(last.dataset.n || 1) + 1; last.textContent = `${line} · ${t('sys.more', { n: last.dataset.n - 1 })}`; }
      else $('#messages').append(h('div', { class: 'sys' }, line));
      return;
    }
    const mine = isMine(m);
    const cont = prev && prev.type !== 'system' && prev.from === m.from && m.ts - prev.ts < 5 * 60e3 && !m.replyTo;
    const el = h('div', { class: `msg${mine ? ' mine' : ''}${cont ? ' cont' : ''}${isMention(m) ? ' mention' : ''}`, id: `m-${m.id}` },
      avatar(m),
      h('div', { class: 'body' },
        h('div', { class: 'meta' }, h('b', { style: `color:${m.color}` }, mine ? t('people.you') : m.name), h('span', {}, fmtTime(m.ts)), h('span', { class: 'lgslot' })),
        h('div', { class: 'bubble' }),
        h('div', { class: 'reacts' })),
      h('div', { class: 'msg-actions' },
        ...QUICK.map((e) => h('button', { onclick: () => socket.emit('react', { id: m.id, emoji: e }) }, e)),
        h('button', { class: 'reply', html: '↩', onclick: () => setReply(m) }),
        h('button', { class: 'pinb', html: icon('pin'), onclick: () => socket.emit('pin', { id: m.id }) }),
      ),
    );
    $('#messages').append(el);
    refreshMsg(m); renderReacts(m); applySearch(el, m);
  }
  function refreshMsg(m) {
    const el = $(`#m-${m.id}`); if (!el || m.type === 'system') return;
    $('.reply', el).title = t('chat.reply'); $('.pinb', el).title = t('chat.pin');
    $('.meta b', el).textContent = isMine(m) ? t('people.you') : m.name;
    const b = $('.bubble', el); b.innerHTML = '';
    b.classList.toggle('media', m.type === 'file' && /^image\//.test(m.file?.mime || ''));
    if (m.replyTo) {
      const q = S.msgs.get(m.replyTo);
      if (q) b.append(h('div', { class: 'quote' }, `${q.name}: ${(displayText(q) || q.text || q.file?.name || '').slice(0, 80)}`));
    }
    if (m.type === 'file') b.append(renderFile(m.file));
    if (m.text) {
      const tx = displayText(m);
      if (tx != null) {
        b.append(h('span', {}, tx));
        if (m.lang !== S.lang) b.append(h('span', { class: 'orig' }, m.text));
      } else {
        b.append(h('span', {}, m.text), h('span', { class: 'orig pending' }, t('chat.translating')));
        requestTranslation(m);
      }
    }
    $('.lgslot', el).replaceChildren(m.lang !== S.lang && m.text ? h('span', { class: 'lg' }, `${m.lang} → ${S.lang}`) : '');
    if (S.room?.pins.includes(m.id)) $('.lgslot', el).append(h('span', { class: 'pinned-tag' }, `📌 ${t('chat.pinned')}`));
  }
  function requestTranslation(m) {
    const key = `${m.id}|${S.lang}`;
    if (translating.has(key)) return;
    translating.add(key);
    setTimeout(() => {
      if (m.translations?.[S.lang]) return;
      const lang = S.lang;
      socket.emit('translate', { text: m.text, from: m.lang, to: lang }, (res) => {
        translating.delete(key);
        if (res?.text) { m.translations[lang] = res.text; if (lang === S.lang) { refreshMsg(m); renderPins(); } }
        else { const p = $(`#m-${m.id} .pending`); if (p) p.textContent = t('chat.translateFailed'); }
      });
    }, Date.now() - m.ts < 3000 ? 2000 : 0);
  }
  const fileIcon = (mime) => (/pdf/.test(mime) ? '📕' : /zip|rar|7z/.test(mime) ? '🗜️' : /sheet|excel|csv/.test(mime) ? '📊' : /word|document/.test(mime) ? '📄' : /presentation|powerpoint/.test(mime) ? '📽️' : /audio/.test(mime) ? '🎵' : /video/.test(mime) ? '🎬' : '📁');
  const openImg = (src) => { $('#lightbox img').src = src; $('#lightbox').classList.remove('hidden'); };
  $('#lightbox').onclick = () => $('#lightbox').classList.add('hidden');
  function renderFile(f) {
    const mime = f.mime || '';
    if (mime.startsWith('image/')) return h('img', { src: f.url, alt: f.name, loading: 'lazy', onclick: () => openImg(f.url) });
    if (f.voice || mime.startsWith('audio/')) return h('div', {}, h('audio', { src: f.url, controls: '', preload: 'metadata' }), f.voice ? null : h('small', {}, f.name));
    if (mime.startsWith('video/')) return h('video', { src: f.url, controls: '', preload: 'metadata' });
    return h('a', { class: 'file-card', href: f.url, download: f.name, target: '_blank', rel: 'noopener' },
      h('span', { class: 'ic' }, fileIcon(mime)), h('span', {}, f.name, h('small', {}, fmtSize(f.size))));
  }
  function renderReacts(m) {
    const box = $(`#m-${m.id} .reacts`); if (!box) return;
    box.replaceChildren(...Object.entries(m.reactions || {}).map(([e, who]) =>
      h('button', { class: who.includes(S.me?.name) ? 'me' : '', title: who.join(', '), onclick: () => socket.emit('react', { id: m.id, emoji: e }) }, `${e} ${who.length}`)));
  }
  let unseen = 0;
  socket.on('chat', (m) => {
    const near = isNearBottom();
    renderMsg(m);
    if (near || isMine(m)) scrollMsgs();
    if (m.type === 'file') renderFiles();
    if (m.type !== 'system' && m.from !== S.me?.id && document.hidden) { unseen++; document.title = `(${unseen}) ${S.room?.title || 'PolyMeet'}`; }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && unseen) { unseen = 0; renderRoom(); } });
  socket.on('chat-translation', ({ id, lang, text, error }) => {
    const m = S.msgs.get(id); if (!m || error) return;
    m.translations[lang] = text;
    if (lang === S.lang) { const near = isNearBottom(); refreshMsg(m); if (near) scrollMsgs(); if (S.room?.pins.includes(id)) renderPins(); }
  });
  socket.on('reactions', ({ id, reactions }) => { const m = S.msgs.get(id); if (m) { m.reactions = reactions; renderReacts(m); } });
  const isNearBottom = () => { const el = $('#messages'); return el.scrollHeight - el.scrollTop - el.clientHeight < 140; };
  const scrollMsgs = () => { const el = $('#messages'); el.scrollTop = el.scrollHeight; };
  function jumpTo(id) {
    const el = $(`#m-${id}`); if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    if (innerWidth <= 1200) $('#app').classList.add('no-panel');
  }
  const searchQ = () => $('#search').value.trim().toLowerCase();
  function applySearch(el, m) {
    const q = searchQ();
    if (!q) { el.style.display = ''; el.classList.remove('hit'); return; }
    const ok = [m.text, displayText(m), m.file?.name, m.name].join(' ').toLowerCase().includes(q);
    el.style.display = ok ? '' : 'none'; el.classList.toggle('hit', ok);
  }
  $('#search').addEventListener('input', () => {
    const q = searchQ();
    $$('#messages .day, #messages .sys').forEach((d) => (d.style.display = q ? 'none' : ''));
    for (const m of S.msgs.values()) { const el = $(`#m-${m.id}`); if (el) applySearch(el, m); }
    if (!q) scrollMsgs();
  });

  // pins
  socket.on('pins', ({ pins, by, pinned }) => {
    const affected = [...new Set([...(S.room?.pins || []), ...pins])];
    S.room.pins = pins;
    affected.forEach((x) => { const m = S.msgs.get(x); if (m) refreshMsg(m); });
    renderPins();
    if (by !== S.me?.name) toast(t(pinned ? 'pins.pinnedBy' : 'pins.unpinnedBy', { by }));
  });
  function renderPins() {
    const list = (S.room?.pins || []).map((id) => S.msgs.get(id)).filter(Boolean).reverse();
    const label = (m) => displayText(m) || m.text || (m.file ? `📎 ${m.file.name}` : '');
    $('#pinBar').classList.toggle('hidden', !list.length);
    if (list.length) $('#pinText').textContent = `${list[0].name}: ${label(list[0])}`;
    $('#pinBar').onclick = (e) => { if (e.target.closest('#pinAll')) return; jumpTo(list[0]?.id); };
    $('#pinList').replaceChildren(...(list.length ? list.map((m) => h('div', { class: 'list-item', onclick: () => jumpTo(m.id) },
      h('div', { class: 'who' }, h('b', {}, m.name), h('span', {}, `${fmtDay(m.ts)} ${fmtTime(m.ts)}`)), label(m)))
      : [h('div', { class: 'empty-mini' }, t('pins.empty'))]));
  }
  $('#pinAll').onclick = () => openPanel('pins');

  function renderFiles() {
    const files = [...S.msgs.values()].filter((m) => m.type === 'file').reverse();
    const imgs = files.filter((m) => /^image\//.test(m.file.mime));
    const others = files.filter((m) => !/^image\//.test(m.file.mime));
    $('#gallery').replaceChildren(...imgs.map((m) => h('img', { src: m.file.url, alt: m.file.name, loading: 'lazy', onclick: () => openImg(m.file.url) })));
    $('#fileList').replaceChildren(...(others.length ? others.map((m) => h('a', { class: 'list-item file-card', href: m.file.url, download: m.file.name, target: '_blank', rel: 'noopener' },
      h('span', { class: 'ic' }, m.file.voice ? '🎙️' : fileIcon(m.file.mime)),
      h('span', {}, m.file.voice ? t('files.voice') : m.file.name, h('small', {}, `${m.name} · ${fmtSize(m.file.size)} · ${fmtTime(m.ts)}`))))
      : imgs.length ? [] : [h('div', { class: 'empty-mini' }, t('files.empty'))]));
  }

  // composer
  const input = $('#chatInput');
  let typingTimer, typingOn = false;
  input.addEventListener('input', () => {
    input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px';
    if (!typingOn) { typingOn = true; socket.emit('typing', true); }
    clearTimeout(typingTimer); typingTimer = setTimeout(() => { typingOn = false; socket.emit('typing', false); }, 1500);
  });
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#chatForm').requestSubmit(); } });
  $('#chatForm').onsubmit = (e) => {
    e.preventDefault();
    const text = input.value.trim(); if (!text) return;
    socket.emit('chat', { type: 'text', text, replyTo: S.replyTo });
    input.value = ''; input.style.height = 'auto'; setReply(null);
    typingOn = false; socket.emit('typing', false);
  };
  function setReply(m) {
    S.replyTo = m?.id || null;
    $('#replyBar').classList.toggle('hidden', !m);
    if (m) { $('#replyBar span').textContent = `↩ ${m.name}: ${(displayText(m) || m.text || m.file?.name || '').slice(0, 70)}`; input.focus(); }
  }
  $('#cancelReply').onclick = () => setReply(null);
  const typers = new Map();
  socket.on('typing', ({ id, name, on }) => {
    on ? typers.set(id, name) : typers.delete(id);
    const n = [...typers.values()];
    $('#typing').textContent = n.length ? t('chat.typing', { names: n.slice(0, 2).join(', ') }) : '';
  });

  // upload
  $('#btnAttach').onclick = () => $('#fileInput').click();
  $('#fileInput').onchange = (e) => { [...e.target.files].forEach((f) => uploadFile(f)); e.target.value = ''; };
  input.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); f.forEach((x) => uploadFile(x)); } });
  const chatEl = $('.chat');
  let dragDepth = 0;
  chatEl.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; $('#dropZone').classList.remove('hidden'); } });
  chatEl.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropZone').classList.add('hidden'); } });
  chatEl.addEventListener('dragover', (e) => e.preventDefault());
  chatEl.addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; $('#dropZone').classList.add('hidden'); [...(e.dataTransfer?.files || [])].forEach((f) => uploadFile(f)); });
  function uploadFile(file, extra = {}) {
    if (file.size > S.cfg.maxFileMb * 1048576) return toast(t('toast.tooBig', { name: file.name, mb: S.cfg.maxFileMb }));
    const fd = new FormData(); fd.append('file', file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('x-session', S.session);
    let close;
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) { close?.(); close = toast(t('toast.uploading', { name: file.name, p: Math.round((e.loaded / e.total) * 100) }), { ms: 20000 }); } };
    xhr.onload = () => {
      close?.();
      let res = {}; try { res = JSON.parse(xhr.responseText); } catch { /* */ }
      if (xhr.status !== 200) return toast(res.error || t('toast.uploadFail'));
      socket.emit('chat', { type: 'file', file: { ...res, ...extra }, replyTo: S.replyTo }); setReply(null);
    };
    xhr.onerror = () => { close?.(); toast(t('toast.uploadFail')); };
    xhr.send(fd);
  }
  let recorder = null, chunks = [], recStart = 0;
  $('#btnVoiceMsg').onclick = async () => {
    if (recorder) { recorder.stop(); return; }
    if (!window.MediaRecorder) return toast(t('err.noRecord'));
    let track;
    try { track = S.micTrack ? S.micTrack.clone() : (await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0]; }
    catch { return toast(t('err.noMic')); }
    track.enabled = true; chunks = []; recStart = Date.now();
    recorder = new MediaRecorder(new MediaStream([track]));
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = () => {
      track.stop();
      $('#btnVoiceMsg').classList.remove('rec'); setIcon($('#btnVoiceMsg'), 'mic');
      const dur = (Date.now() - recStart) / 1000, type = recorder.mimeType || 'audio/webm';
      recorder = null;
      if (dur < 0.8) return toast(t('toast.tooShort'));
      const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
      uploadFile(new File(chunks, `voice-${Date.now()}.${ext}`, { type }), { voice: true });
    };
    recorder.start();
    $('#btnVoiceMsg').classList.add('rec'); setIcon($('#btnVoiceMsg'), 'stop');
    toast(t('toast.recording'));
  };

  // ================= MEETING =================
  const callBtn = () => (S.inCall ? openPanel('call') : joinCall());
  $('#btnCall').onclick = callBtn; $('#btnCallPanel').onclick = callBtn; $('#btnCallTop').onclick = callBtn;
  const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

  async function joinCall() {
    if (!window.isSecureContext) return toast(t('err.https'));
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      S.micTrack = st.getAudioTracks()[0]; S.micOn = !S.micLocked;
      S.micTrack.enabled = S.micOn;
    } catch { S.micTrack = null; S.micOn = false; toast(t('err.noMicCall'), { ms: 4500 }); }
    if (!SR) toast(t('err.noStt'), { ms: 6000 });
    S.inCall = true;
    openPanel('call');
    $('#callIdle').classList.add('hidden'); $('#callLive').classList.remove('hidden');
    $('#grid').innerHTML = '';
    addTile(S.me.id, true);
    socket.emit('update-me', { inCall: true, mic: S.micOn });
    for (const u of S.users.values()) if (u.inCall && u.id !== S.me.id) { addTile(u.id); createPeer(u.id, true); }
    unlockAudio();
    refreshControls(); renderCallCard(); startStt(); updateStage();
  }
  function teardownCall(notify) {
    stopStt(); stopSpeech();
    for (const id of [...S.peers.keys()]) closePeer(id);
    [S.micTrack, S.camTrack, S.screenTrack].forEach((tr) => tr?.stop());
    Object.assign(S, { micTrack: null, camTrack: null, screenTrack: null, micOn: false, camOn: false, screenOn: false, handOn: false, inCall: false, spotlight: null, wasPresenting: null });
    meters.clear();
    $('#grid').innerHTML = ''; $('#subtitles').innerHTML = '';
    $('#callIdle').classList.remove('hidden'); $('#callLive').classList.add('hidden');
    $('#app').classList.remove('call-expanded');
    $('#presentBanner').classList.add('hidden');
    if (notify && S.joined) socket.emit('update-me', { inCall: false });
  }
  $('#cLeave').onclick = () => { teardownCall(true); renderCallCard(); toast(t('call.left')); };
  $('#cExpand').onclick = () => $('#app').classList.toggle('call-expanded');
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeMenu(); closeModal(); $('#lightbox').classList.add('hidden'); }
    if (!S.inCall || !e.ctrlKey) return;
    if (e.key === 'd') { e.preventDefault(); $('#cMic').click(); }
    if (e.key === 'e') { e.preventDefault(); $('#cCam').click(); }
  });

  // tiles
  function addTile(id, isMe = false) {
    if ($(`#tile-${CSS.escape(id)}`)) return;
    const u = S.users.get(id); if (!u) return;
    const video = h('video', { autoplay: '', playsinline: '' });
    if (isMe) video.muted = true;
    const tile = h('div', { class: `tile${isMe ? ' me' : ''}`, id: `tile-${id}` },
      video, h('div', { class: 'avatar' }, avatar(u, 'lg')),
      h('div', { class: 'label' }, h('span', { class: 'mic' }), h('span', { class: 'nm' }), h('span', { class: 'flag' })),
      h('div', { class: 'tools' },
        h('button', { title: t('call.spotlight'), html: icon('pin'), onclick: () => { S.spotlight = S.spotlight === id ? null : id; updateStage(); } }),
        h('button', { title: t('call.fullscreen'), html: icon('full'), onclick: () => tile.requestFullscreen?.() }),
        h('button', { title: t('call.pip'), html: icon('pip'), onclick: () => video.requestPictureInPicture?.().catch(() => toast(t('err.pip'))) }),
      ));
    $('#grid').append(tile);
    const p = S.peers.get(id); if (p) video.srcObject = p.stream;
    if (isMe) { refreshLocalVideo(); watchLevel(id); }
    updateTile(id); layoutGrid(); applyVolumes();
  }
  function removeTile(id) { closePeer(id); $(`#tile-${CSS.escape(id)}`)?.remove(); if (S.spotlight === id) S.spotlight = null; layoutGrid(); }
  function updateTile(id) {
    const tile = $(`#tile-${CSS.escape(id)}`); const u = S.users.get(id);
    if (!tile || !u) return;
    const isMe = id === S.me?.id;
    $('.nm', tile).textContent = isMe ? t('people.you') : u.name;
    $('.flag', tile).textContent = u.lang;
    setIcon($('.mic', tile), u.mic ? '' : 'micOff');
    tile.classList.toggle('has-video', !!(u.cam || u.screen));
    tile.classList.toggle('screen-share', !!u.screen);
    tile.classList.toggle('screen', isMe && S.screenOn);
    const hand = $('.hand', tile);
    if (u.hand && !hand) tile.append(h('div', { class: 'hand' }, '✋'));
    if (!u.hand && hand) hand.remove();
  }
  function layoutGrid() {
    const n = $('#grid').children.length;
    $('#grid').style.setProperty('--cols', n > 3 ? 2 : 1);
    $('#grid').style.setProperty('--xcols', n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4);
    $('#grid').style.setProperty('--scols', Math.min(Math.max(n - 1, 1), 3));
    $('#grid').style.setProperty('--srows', Math.max(n - 1, 3));
  }
  // Bố cục trình chiếu: màn hình được chia sẻ (hoặc người được ghim) hiển thị lớn
  function updateStage() {
    if (!S.inCall) return;
    const presenter = [...S.users.values()].find((u) => u.inCall && u.screen);
    const featured = (S.spotlight && $(`#tile-${CSS.escape(S.spotlight)}`) && S.spotlight) || presenter?.id || null;
    $('#grid').classList.toggle('stage', !!featured && $('#grid').children.length > 1);
    $$('#grid .tile').forEach((tl) => tl.classList.toggle('featured', tl.id === `tile-${featured}`));
    const ft = featured && $(`#tile-${CSS.escape(featured)}`); if (ft && ft !== $('#grid').firstElementChild) $('#grid').prepend(ft);
    $('#presentBanner').classList.toggle('hidden', !presenter);
    if (presenter) $('#presentText').textContent = presenter.id === S.me.id ? t('call.youPresenting') : t('call.presenting', { name: presenter.name });
    const pid = presenter?.id || null;
    if (pid && pid !== S.wasPresenting && pid !== S.me.id) { $('#app').classList.add('call-expanded'); openPanel('call'); }
    S.wasPresenting = pid;
  }
  function refreshLocalVideo() {
    const tile = S.me && $(`#tile-${CSS.escape(S.me.id)}`); if (!tile) return;
    const tr = S.screenTrack || (S.camOn ? S.camTrack : null);
    $('video', tile).srcObject = tr ? new MediaStream([tr]) : null;
  }
  // Âm lượng giọng gốc: khi bật giọng đọc dịch, giọng người nói ngôn ngữ khác được hạ xuống (như phiên dịch cabin)
  function applyVolumes() {
    for (const [id] of S.peers) {
      const v = $(`#tile-${CSS.escape(id)} video`); const u = S.users.get(id);
      if (!v || !u) continue;
      v.volume = S.prefs.tts && u.lang !== S.lang ? S.prefs.origVol / 100 : 1;
    }
  }

  let audioCtx;
  const meters = new Map();
  function watchLevel(id) {
    try {
      audioCtx ||= new AudioContext(); audioCtx.resume?.();
      const tr = id === S.me?.id ? S.micTrack : S.peers.get(id)?.stream.getAudioTracks()[0];
      if (!tr) return;
      const src = audioCtx.createMediaStreamSource(new MediaStream([tr]));
      const an = audioCtx.createAnalyser(); an.fftSize = 512; src.connect(an);
      meters.set(id, { an, buf: new Uint8Array(an.fftSize) });
    } catch { /* */ }
  }
  setInterval(() => {
    for (const [id, { an, buf }] of meters) {
      an.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) sum += (v - 128) ** 2;
      $(`#tile-${CSS.escape(id)}`)?.classList.toggle('speaking', Math.sqrt(sum / buf.length) > 6 && !!S.users.get(id)?.mic);
    }
  }, 150);

  // WebRTC mesh
  function createPeer(id, initiator) {
    const pc = new RTCPeerConnection(ICE);
    const peer = { pc, stream: new MediaStream(), pending: [], aSender: null, vSender: null };
    S.peers.set(id, peer);
    if (initiator) {
      peer.aSender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      peer.vSender = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
      applyLocalTracks(peer);
    }
    pc.onicecandidate = (e) => e.candidate && socket.emit('signal', { to: id, data: { candidate: e.candidate } });
    pc.ontrack = (e) => {
      peer.stream.addTrack(e.track);
      const v = $(`#tile-${CSS.escape(id)} video`);
      if (v && v.srcObject !== peer.stream) v.srcObject = peer.stream;
      if (e.track.kind === 'audio') watchLevel(id);
      applyVolumes();
    };
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') pc.restartIce?.(); };
    if (initiator) (async () => {
      await pc.setLocalDescription(await pc.createOffer());
      socket.emit('signal', { to: id, data: { sdp: pc.localDescription } });
    })();
    return peer;
  }
  function applyLocalTracks(peer) {
    peer.aSender?.replaceTrack(S.micTrack || null);
    peer.vSender?.replaceTrack(S.screenTrack || (S.camOn ? S.camTrack : null) || null);
    if (peer.vSender && S.screenTrack) {
      // ưu tiên độ nét cho màn hình trình chiếu
      const p = peer.vSender.getParameters(); p.encodings ||= [{}];
      if (p.encodings[0]) { p.encodings[0].maxBitrate = 2_500_000; peer.vSender.setParameters(p).catch(() => {}); }
    }
  }
  function closePeer(id) { const p = S.peers.get(id); if (!p) return; p.pc.close(); S.peers.delete(id); meters.delete(id); }
  socket.on('signal', async ({ from, data }) => {
    if (!S.inCall) return;
    let peer = S.peers.get(from);
    try {
      if (data.sdp?.type === 'offer') {
        if (peer && peer.pc.signalingState === 'have-local-offer' && S.me.id > from) return;
        if (peer) closePeer(from);
        addTile(from);
        peer = createPeer(from, false);
        await peer.pc.setRemoteDescription(data.sdp);
        for (const tr of peer.pc.getTransceivers()) {
          tr.direction = 'sendrecv';
          if (tr.receiver.track.kind === 'audio') peer.aSender = tr.sender; else peer.vSender = tr.sender;
        }
        applyLocalTracks(peer);
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        socket.emit('signal', { to: from, data: { sdp: peer.pc.localDescription } });
        for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c);
      } else if (data.sdp && peer) {
        await peer.pc.setRemoteDescription(data.sdp);
        for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c);
      } else if (data.candidate && peer) {
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate); else peer.pending.push(data.candidate);
      }
    } catch (err) { console.warn('signal', err); }
  });
  const forEachPeer = (fn) => S.peers.forEach(fn);

  // controls
  async function setMic(on) {
    if (on && S.micLocked) return toast(t('force.lockedHint'));
    if (!S.micTrack && on) {
      try {
        S.micTrack = (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })).getAudioTracks()[0];
        forEachPeer(applyLocalTracks); watchLevel(S.me.id);
      } catch { return toast(t('err.noMic')); }
    }
    S.micOn = on && !!S.micTrack; if (S.micTrack) S.micTrack.enabled = S.micOn;
    socket.emit('update-me', { mic: S.micOn }); S.micOn ? startStt() : stopStt(); refreshControls();
  }
  async function setCam(on) {
    if (on) {
      try { S.camTrack = (await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } })).getVideoTracks()[0]; }
      catch { return toast(t('err.noCam')); }
    } else { S.camTrack?.stop(); S.camTrack = null; }
    S.camOn = on;
    if (!S.screenOn) forEachPeer(applyLocalTracks);
    refreshLocalVideo(); socket.emit('update-me', { cam: on }); refreshControls();
  }
  async function setScreen(on) {
    if (on) {
      if (!navigator.mediaDevices.getDisplayMedia) return toast(t('err.noScreen'));
      if (!S.room.settings.allowShare && !amMod()) return toast(t('err.shareNotAllowed'));
      try {
        S.screenTrack = (await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false })).getVideoTracks()[0];
        S.screenTrack.contentHint = 'detail';
        S.screenTrack.onended = () => setScreen(false);
      } catch { return; }
    } else { S.screenTrack?.stop(); S.screenTrack = null; }
    S.screenOn = on;
    forEachPeer(applyLocalTracks); refreshLocalVideo(); socket.emit('update-me', { screen: on }); refreshControls();
    if (on) toast(t('call.youPresenting'));
  }
  function refreshControls() {
    const mic = S.micOn && !!S.micTrack;
    $('#cMic').classList.toggle('off', !mic); $('#cMic').classList.toggle('lockd', S.micLocked);
    setIcon($('#cMic'), mic ? 'mic' : 'micOff');
    $('#cCam').classList.toggle('on', S.camOn); setIcon($('#cCam'), S.camOn ? 'video' : 'videoOff');
    $('#cScreen').classList.toggle('on', S.screenOn);
    $('#cStt').classList.toggle('on', S.sttOn);
    $('#cTts').classList.toggle('on', S.prefs.tts);
    $('#cHand').classList.toggle('on', S.handOn);
    if (S.me) updateTile(S.me.id);
  }
  $('#cMic').onclick = () => setMic(!(S.micOn && S.micTrack));
  $('#cCam').onclick = () => setCam(!S.camOn);
  $('#cScreen').onclick = () => setScreen(!S.screenOn);
  $('#cHand').onclick = () => { S.handOn = !S.handOn; socket.emit('update-me', { hand: S.handOn }); refreshControls(); };
  $('#cStt').onclick = () => {
    if (!SR) return toast(t('err.noStt'));
    S.sttOn = !S.sttOn; S.sttOn ? startStt() : stopStt(); refreshControls();
    toast(t(S.sttOn ? 'toast.sttOn' : 'toast.sttOff'));
  };
  $('#cTts').onclick = () => { S.prefs.tts = !S.prefs.tts; savePrefs(); applyPrefs(); toast(t(S.prefs.tts ? 'toast.ttsOn' : 'toast.ttsOff')); };

  // lệnh từ chủ phòng
  socket.on('force', (f) => {
    if ('mic' in f && !f.mic) { if (f.locked) S.micLocked = true; if (S.inCall) setMic(false); toast(t(f.locked ? 'force.mutedLocked' : 'force.muted', { by: f.by })); }
    if (f.micUnlocked) { S.micLocked = false; refreshControls(); toast(t('force.unlocked', { by: f.by })); }
    if ('cam' in f && !f.cam && S.camOn) { setCam(false); toast(t('force.cam', { by: f.by })); }
    if ('screen' in f && !f.screen && S.screenOn) { setScreen(false); toast(t(f.replaced ? 'force.screenReplaced' : 'force.screen', { by: f.by })); }
    if ('hand' in f && !f.hand && S.handOn) { S.handOn = false; socket.emit('update-me', { hand: false }); refreshControls(); }
    if (f.leaveCall && S.inCall) { teardownCall(true); renderCallCard(); toast(t('force.ended', { by: f.by }), { ms: 5000 }); }
  });

  // ================= Speech-to-text =================
  let rec = null, recWanted = false, segN = 0, ver = 0, lastInterim = 0, interimTimer = null;
  const newSeg = () => `${Date.now().toString(36)}${(segN++).toString(36)}`;
  let curSeg = newSeg();
  function startStt() {
    if (!SR || !S.sttOn || !S.micOn || !S.micTrack || !S.inCall) return;
    recWanted = true;
    if (rec) return;
    rec = new SR();
    rec.lang = BCP47[S.lang] || S.lang; rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i], txt = r[0].transcript.trim();
        if (r.isFinal) { clearTimeout(interimTimer); if (txt) socket.emit('caption', { seg: curSeg, text: txt, final: true, v: ++ver }); curSeg = newSeg(); }
        else interim += r[0].transcript;
      }
      interim = interim.trim();
      if (interim) sendInterim(interim);
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { S.sttOn = false; recWanted = false; refreshControls(); toast(t('err.sttDenied')); } };
    rec.onend = () => { rec = null; if (recWanted) setTimeout(startStt, 150); };
    try { rec.start(); } catch { rec = null; }
  }
  // gửi câu đang nói dở mỗi ~250ms để người nghe thấy bản dịch gần như tức thì
  function sendInterim(text) {
    clearTimeout(interimTimer);
    const gap = Date.now() - lastInterim;
    const send = () => { lastInterim = Date.now(); socket.emit('caption', { seg: curSeg, text, final: false, v: ++ver }); };
    if (gap > 250) send(); else interimTimer = setTimeout(send, 250 - gap);
  }
  function stopStt() { recWanted = false; clearTimeout(interimTimer); try { rec?.abort(); } catch { /* */ } rec = null; }
  function restartStt() { stopStt(); setTimeout(startStt, 300); }

  // ================= captions =================
  socket.on('caption', (c) => {
    const key = `${c.from}:${c.seg}`;
    let st = S.caps.get(key);
    if (!st) { st = { ...c, orig: '', tr: null, trV: -1, ts: Date.now() }; S.caps.set(key, st); }
    if (c.v < (st.v || 0) && !c.final) return;
    st.v = c.v; st.orig = c.text; st.final = st.final || c.final;
    if (c.srcLang === S.lang) { st.tr = c.text; st.trV = c.v; st.trFinal = st.final; }
    renderCaption(st);
    if (st.final) finalizeCaption(st);
  });
  socket.on('caption-translation', (c) => {
    if (c.lang !== S.lang) return;
    const st = S.caps.get(`${c.from}:${c.seg}`); if (!st) return;
    if (st.trFinal) return;
    if (c.error) { if (c.done) { st.trError = true; st.trFinal = true; } renderCaption(st); return; }
    if (c.v < st.trV) return;
    st.trV = c.v; st.tr = c.text;
    if (c.done) st.trFinal = true;
    renderCaption(st);
    if (st.final) finalizeCaption(st);
  });
  function renderCaption(st) {
    if (!S.inCall) return;
    let el = st.el;
    if (!el || !el.isConnected) {
      el = st.el = h('div', { class: 'sub-line' }, h('span', { class: 'who', style: `color:${st.color}` }), h('span', { class: 'tr' }), h('span', { class: 'orig' }));
      $('#subtitles').append(el);
      while ($('#subtitles').children.length > 3) $('#subtitles').firstElementChild.remove();
    }
    const same = st.srcLang === S.lang;
    $('.who', el).textContent = st.from === S.me?.id ? `${t('people.you')}:` : `${st.name}:`;
    $('.tr', el).textContent = st.tr ?? (st.trError ? st.orig : `${st.orig} …`);
    $('.orig', el).textContent = same || !S.prefs.showOrig ? '' : `${st.srcLang.toUpperCase()} · ${st.orig}`;
    el.classList.toggle('interim', !st.final);
    clearTimeout(st.rmTimer);
    st.rmTimer = setTimeout(() => el.remove(), st.final ? 9000 : 15000);
  }
  function finalizeCaption(st) {
    const same = st.srcLang === S.lang;
    if (!st.tItem) {
      st.tItem = h('div', { class: 'list-item' },
        h('div', { class: 'who' }, h('b', { style: `color:${st.color}` }, st.name), h('span', {}, fmtTime(st.ts))),
        h('span', { class: 'x' }), h('span', { class: 'o' }));
      $('#transcript').append(st.tItem); $('#transcript').scrollTop = 1e9;
      S.transcript.push(st);
    }
    $('.x', st.tItem).textContent = st.tr ?? st.orig;
    $('.o', st.tItem).textContent = same ? '' : st.orig;
    if (st.trFinal && !st.spoken && S.prefs.tts && S.inCall && st.from !== S.me?.id && !same && st.tr && !st.trError) {
      st.spoken = true; speak(st.tr, st.from, st);
    }
  }

  // ================= AI voice (liền mạch, tự nhiên) =================
  const speakerSlot = new Map();
  const slotOf = (id) => { if (!speakerSlot.has(id)) speakerSlot.set(id, speakerSlot.size); return speakerSlot.get(id); };
  const queue = [];
  let playing = null;
  let voices = [];
  if ('speechSynthesis' in window) { voices = speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => (voices = speechSynthesis.getVoices()); }
  function unlockAudio() { const a = new Audio(); a.muted = true; a.play().catch(() => {}); audioCtx ||= new AudioContext(); audioCtx.resume?.(); }

  function speak(text, fromId, st) {
    const slot = slotOf(fromId);
    const gender = S.prefs.voice === 'auto' ? (slot % 2 ? 'm' : 'f') : S.prefs.voice;
    const item = { text, fromId, st, slot, gender };
    if (S.cfg.tts) {
      // tải trước âm thanh ngay khi vào hàng đợi -> câu sau nối liền câu trước, không khựng
      const qs = new URLSearchParams({ t: S.session, text, lang: S.lang, g: gender, s: String(Math.floor(slot / 2)) });
      item.audio = new Audio(`/api/tts?${qs}`);
      item.audio.preload = 'auto';
    }
    queue.push(item);
    pump();
  }
  function pump() {
    if (playing || !queue.length) return;
    const item = (playing = queue.shift());
    // nếu đang tồn nhiều câu thì đọc nhanh hơn một chút để bắt kịp người nói
    const rate = (S.prefs.rate / 100) * (queue.length >= 2 ? 1.15 : queue.length === 1 ? 1.07 : 1);
    item.st?.el?.classList.add('speaking-now');
    const done = () => { item.st?.el?.classList.remove('speaking-now'); if (playing === item) playing = null; pump(); };
    if (item.audio) {
      item.audio.playbackRate = rate;
      item.audio.preservesPitch = true;
      item.audio.onended = done;
      item.audio.onerror = () => { item.audio = null; browserSpeak(item, rate, done); };
      item.audio.play().catch(() => { item.audio = null; browserSpeak(item, rate, done); });
    } else browserSpeak(item, rate, done);
  }
  // Giọng trình duyệt: chọn giọng neural "Natural/Online/Google" tốt nhất, đọc cả câu liền mạch
  function bestVoice(gender) {
    const tag = (BCP47[S.lang] || S.lang).toLowerCase();
    const cands = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(S.lang));
    const fem = /female|woman|zira|aria|jenny|hoaimy|xiaoxiao|nanami|sunhi|denise|katja|elvira|francisca|premwadee|gadis|yasmin|salma|swara|sreymom|keomany|svetlana|elsa|samantha|victoria|karen|moira|tessa|linh|mei|kyoko|yuna/i;
    const score = (v) => (/natural|neural/i.test(v.name) ? 10 : 0) + (/online/i.test(v.name) ? 6 : 0) + (/google/i.test(v.name) ? 5 : 0)
      + (/premium|enhanced|siri/i.test(v.name) ? 4 : 0) + (v.lang.toLowerCase().replace('_', '-') === tag ? 2 : 0) + (!v.localService ? 1 : 0)
      + (gender === 'm' ? (fem.test(v.name) ? -2 : 1) : (fem.test(v.name) ? 1 : 0));
    return cands.sort((a, b) => score(b) - score(a))[0] || null;
  }
  function browserSpeak(item, rate, done) {
    if (!('speechSynthesis' in window)) return done();
    const u = new SpeechSynthesisUtterance(item.text);
    u.lang = BCP47[S.lang]; u.voice = bestVoice(item.gender); u.rate = Math.min(1.3, rate); u.pitch = 1;
    u.onend = u.onerror = done;
    speechSynthesis.speak(u);
  }
  function stopSpeech() {
    queue.length = 0;
    if (playing?.audio) { playing.audio.pause(); playing.audio = null; }
    playing = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  $('#btnExport').onclick = () => {
    const lines = [`${S.room?.title || S.roomId} — PolyMeet`, `${new Date().toLocaleString(BCP47[S.lang])} · ${NATIVE[S.lang]}`, ''];
    const pins = (S.room?.pins || []).map((id) => S.msgs.get(id)).filter(Boolean);
    if (pins.length) { lines.push(`== ${t('tab.pins')} ==`); pins.forEach((m) => lines.push(`- ${m.name}: ${displayText(m) || m.text || m.file?.name}`)); lines.push(''); }
    lines.push(`== ${t('tab.notes')} ==`);
    for (const st of S.transcript) {
      lines.push(`[${fmtTime(st.ts)}] ${st.name}: ${st.tr ?? st.orig}`);
      if (st.srcLang !== S.lang) lines.push(`    (${st.srcLang}) ${st.orig}`);
    }
    lines.push('', '== Chat ==');
    for (const m of S.msgs.values()) {
      if (m.type === 'system') continue;
      lines.push(`[${fmtTime(m.ts)}] ${m.name}: ${m.type === 'file' ? `[file] ${m.file.name} ${location.origin}${m.file.url}` : displayText(m) ?? m.text}`);
      if (m.type === 'text' && m.lang !== S.lang) lines.push(`    (${m.lang}) ${m.text}`);
    }
    const a = h('a', { href: URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' })), download: `polymeet-${S.roomId}.txt` });
    a.click(); URL.revokeObjectURL(a.href);
  };

  // emoji
  ['👍', '👏', '❤️', '😂', '😮', '🎉', '🤔', '🙏'].forEach((e) => $('#emojiPop').append(h('button', { onclick: () => { socket.emit('emoji', e); $('#emojiPop').classList.add('hidden'); } }, e)));
  $('#cEmoji').onclick = (e) => { e.stopPropagation(); $('#emojiPop').classList.toggle('hidden'); };
  document.addEventListener('click', (e) => { if (!e.target.closest('.emoji-wrap')) $('#emojiPop').classList.add('hidden'); });
  socket.on('emoji', ({ name, emoji }) => {
    if (!S.inCall) return;
    const f = h('div', { class: 'floater', style: `left:${10 + Math.random() * 70}%` }, emoji, h('small', {}, name));
    $('#floaters').append(f); setTimeout(() => f.remove(), 3100);
  });

  addEventListener('popstate', () => location.reload());
  applyPrefs();
  boot();
})();
