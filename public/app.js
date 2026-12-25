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
  const rid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const byId = (id) => document.getElementById(id);
  const isMobile = () => matchMedia('(max-width: 760px)').matches;
  const noHover = () => matchMedia('(hover: none)').matches;
  const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // ================= icons =================
  const ICONS = {
    wave: '<path d="M3 10v4M7 7v10M11 4v16M15 8v8M19 6v12M22 11v2"/>',
    sparkle: '<path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 3v4M21 5h-4"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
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
    volumeX: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="m23 9-6 6M17 9l6 6"/>',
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
    poll: '<path d="M5 20v-8M12 20V4M19 20v-5"/><path d="M3 20h18"/>',
    quiz: '<path d="m3 6 2 2 3-4M3 17l2 2 3-4M12 6h9M12 17h9"/>',
    check: '<path d="M20 6 9 17l-5-5"/>',
    crown: '<path d="m2 7 4 10h12l4-10-5 4-5-7-5 7z"/>',
    full: '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
    pip: '<rect x="2" y="4" width="20" height="16" rx="2"/><rect x="12" y="12" width="7" height="5" rx="1"/>',
    at: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
    userX: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="m17 8 5 5M22 8l-5 5"/>',
    userPlus: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6M22 11h-6"/>',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    penArrow: '<path d="M6 18 18 6M9 6h9v9"/>',
    penRect: '<rect x="4" y="6" width="16" height="12" rx="2"/>',
    penLaser: '<circle cx="12" cy="12" r="3" fill="currentColor"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.300 16.300l2.1 2.1M18.4 5.600l-2.1 2.1M7.700 16.300l-2.1 2.1"/>',
    penUndo: '<path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>',
    back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
    backdrop: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="12" cy="10" r="3"/><path d="M6.5 21c.4-3.600 2.500-5.500 5.500-5.500s5.100 1.900 5.500 5.500"/>',
    minus: '<path d="M5 12h14"/>',
    folder: '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    reply: '<path d="M9 17 4 12l5-5"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/>',
    external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  };
  const icon = (n) => `<svg viewBox="0 0 24 24" width="1.15em" height="1.15em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] || ''}</svg>`;
  const setIcon = (el, n) => { if (el) el.innerHTML = icon(n); };
  $$('[data-i]').forEach((el) => { const keep = [...el.children].filter((c) => c.classList.contains('badge')); setIcon(el, el.dataset.i); el.append(...keep); });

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
    if (!EN['home.create']) EN = await fetch('/api/i18n/en').then((r) => r.json());
    if (lang === 'en') DICT = EN;
    else {
      const slow = setTimeout(() => toast(t('toast.loadingLang'), { ms: 8000 }), 600);
      try { DICT = await fetch(`/api/i18n/${lang}`, { signal: AbortSignal.timeout?.(8000) }).then((r) => r.json()); } catch { DICT = EN; toast(t('tk.fail')); }
      clearTimeout(slow);
    }
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    applyI18n();
  }

  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true; // đang chạy như ứng dụng đã cài

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  // ================= state =================
  const PREFS_DEFAULT = { tts: true, listen: 'speaker', myVoice: '', origVol: 20, rate: 115, showOrig: true, subSize: 'm', v2: true, cam: { bg: 'none', smooth: 0, bright: 0, warm: 0, id: '' } };
  const savedPrefs = JSON.parse(localStorage.getItem('pm_prefs') || '{}');
  if (!savedPrefs.v2) { // bản cũ: giọng "tự động" xen kẽ nam/nữ, tốc độ 1.0 -> giọng theo người nói, đọc nhanh hơn
    savedPrefs.listen = savedPrefs.voice && savedPrefs.voice !== 'auto' ? savedPrefs.voice : 'speaker';
    delete savedPrefs.voice;
    if (!savedPrefs.rate || savedPrefs.rate <= 100) savedPrefs.rate = 115;
    savedPrefs.v2 = true;
  }
  const S = {
    cfg: null, roomId: null, roomInfo: null, room: null, me: null, session: null,
    name: localStorage.getItem('pm_name') || '',
    lang: localStorage.getItem('pm_lang') || '',
    did: localStorage.getItem('pm_did') || '',
    hostKey: null, guestToken: null,
    users: new Map(), peers: new Map(), msgs: new Map(), lobby: [], seenLobby: new Set(),
    inCall: false, micOn: false, camOn: false, screenOn: false, sttOn: true, handOn: false, micLocked: false,
    micTrack: null, camTrack: null, screenTrack: null,
    joined: false, replyTo: null, lastMsg: null, spotlight: null,
    caps: new Map(), transcript: [],
    conv: 'group', unread: new Map(), dmOpen: new Set(), localMuted: new Set(), ann: new Map(), pending: new Map(), staged: [], callUnread: 0,
    prefs: { ...PREFS_DEFAULT, ...savedPrefs },
  };
  if (!/^[a-f0-9]{24}$/.test(S.did)) {
    S.did = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('pm_did', S.did);
  }
  const savePrefs = () => localStorage.setItem('pm_prefs', JSON.stringify(S.prefs));
  savePrefs();
  const isMod = (u) => u && (u.role === 'host' || u.role === 'cohost');
  const amMod = () => isMod(S.me);
  const userByUid = (uid) => { let hit; for (const u of S.users.values()) if (u.uid === uid) { if (!u.away) return u; hit ||= u; } return hit; };
  const docQueue = [];
  const socket = io({ autoConnect: true, transports: ['websocket', 'polling'] });

  // chiều cao vùng nhìn thấy thật (bàn phím điện thoại mở/đóng) -> ô gõ chữ luôn hiện
  const setVh = () => document.documentElement.style.setProperty('--app-h', `${Math.round(window.visualViewport?.height || innerHeight)}px`);
  setVh();
  window.visualViewport?.addEventListener('resize', () => { setVh(); if (document.activeElement === input) scrollMsgs(); });
  addEventListener('resize', setVh);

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
  const huMark = (el, id) => { if (id) el.dataset.hu = id; return el; };
  function show(id) {
    $$('.screen').forEach((s) => s.classList.toggle('hidden', s.id !== id));
    const el = byId(id); el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter');
    if (id === 'home') renderRecent();
    renderMeets?.();
  }
  function notice(titleKey, textKey, vars) {
    $('#noticeTitle').textContent = t(titleKey, vars);
    $('#noticeText').textContent = t(textKey, vars);
    show('notice');
  }
  $('#noticeBtn').onclick = () => { location.href = '/app'; };
  function openSheet(title, ...body) {
    $('#sheetTitle').textContent = title;
    $('#sheetBody').replaceChildren(...body);
    $('#sheet').classList.remove('hidden');
  }
  const closeSheet = () => { $('#sheet').classList.add('hidden'); const f = S.onSheetClose; S.onSheetClose = null; f?.(); };
  $('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet' || e.target.closest('[data-close]')) closeSheet(); });

  // ================= cuộc họp gần đây (mở nhiều cuộc họp cùng lúc) =================
  const recent = () => { try { return JSON.parse(localStorage.getItem('pm_rooms') || '[]'); } catch { return []; } };
  function rememberRoom() {
    const l = recent().filter((r) => r.id !== S.roomId);
    l.unshift({ id: S.roomId, title: S.room?.title || '', ts: Date.now(), host: !!S.hostKey });
    localStorage.setItem('pm_rooms', JSON.stringify(l.slice(0, 15)));
  }
  function renderRecent() {
    // Danh sách cuộc họp gần đây không hiển thị ở trang chính nữa — quản lý trong /admin
    $('#recentWrap')?.classList.add('hidden');
  }
  async function createMeeting(info) {
    const res = await fetch('/api/rooms', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(info) });
    const r = await res.json();
    if (!res.ok) throw new Error(r.error || 'error');
    localStorage.setItem(`pm_host_${r.id}`, r.hostKey);
    return r;
  }

  // ================= boot =================
  async function boot() {
    S.cfg = await fetch('/api/config').then((r) => r.json());
    // Ngôn ngữ: khách tự chọn thì giữ nguyên; chưa chọn thì mỗi lần mở đều theo quốc gia của địa chỉ IP
    const g = S.cfg.geo || {}, store = localStorage;
    const manual = S.lang && store.getItem('pm_lang_src') !== 'auto';
    let offer = null;
    if (!manual) {
      S.lang = g.lang || S.lang || (navigator.languages || []).map((l) => l.slice(0, 2)).find((l) => NATIVE[l]) || 'en';
      store.setItem('pm_lang', S.lang); store.setItem('pm_lang_src', 'auto');
    } else if (g.country && g.lang && g.lang !== S.lang && store.getItem('pm_lang_cc') && store.getItem('pm_lang_cc') !== g.country) offer = g.lang;
    if (g.country) store.setItem('pm_lang_cc', g.country);
    await loadLang(S.lang);
    if (offer) setTimeout(() => toast(`${NATIVE[offer]}?`, { ms: 12000, actions: [[NATIVE[offer], () => chooseLang(offer), 'accent']] }), 800); // sang nước khác: hỏi, không tự đổi lựa chọn của khách
    const flash = sessionStorage.getItem('pm_flash');
    if (flash) { sessionStorage.removeItem('pm_flash'); setTimeout(() => toast(flash, { ms: 7000 }), 400); }
    const m = location.pathname.match(/^\/r\/([a-z0-9-]{4,40})$/);
    if (m) {
      S.roomId = m[1];
      // Quản trị viên mở phòng với quyền chủ phòng: /r/<id>#host=<khóa> -> lưu khóa rồi xoá khỏi thanh địa chỉ
      const hk = location.hash.match(/^#host=([a-f0-9]{32})$/);
      if (hk) { localStorage.setItem(`pm_host_${S.roomId}`, hk[1]); history.replaceState(null, '', location.pathname); }
      S.hostKey = localStorage.getItem(`pm_host_${S.roomId}`);
      S.guestToken = localStorage.getItem(`pm_guest_${S.roomId}`);
      const info = await fetch(`/api/rooms/${S.roomId}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!info) return notice('err.notfoundTitle', 'err.notfound');
      S.roomInfo = info;
      // Khách mới: luôn hỏi ngôn ngữ trước tiên. Chủ phòng / khách đã được duyệt quay lại: vào thẳng.
      // Tab này vừa ở trong phòng (iPad tự tải lại trang) hoặc chuyển từ cột "Cuộc họp của tôi": vào lại luôn.
      const known = S.hostKey || S.guestToken;
      if (known && S.name && sessionStorage.getItem('pm_in') === S.roomId) { openPrejoin(); connect(); }
      else openPrejoin();
    } else show('home');
  }

  // ================= language picker =================
  let afterPick = null;
  let langFrom = null; // màn hình trước đó, để nút Quay lại trở về đúng chỗ
  function pickLang(next, from) {
    afterPick = next; langFrom = from || null;
    $('#langBack').classList.toggle('hidden', !langFrom);
    $('#langRoom').classList.toggle('hidden', !S.roomInfo || S.joined);
    if (S.roomInfo) $('#langRoom').textContent = `PolyMeet · ${S.roomInfo.title || S.roomId}`;
    renderLangGrid('');
    $('#langSearch').value = '';
    show('langScreen');
    if (!noHover()) setTimeout(() => $('#langSearch').focus(), 100);
  }
  function renderLangGrid(q) {
    q = q.toLowerCase();
    $('#langGrid').replaceChildren(...LANGS.filter(([c, n, e]) => !q || `${c} ${n} ${e}`.toLowerCase().includes(q)).map(([c, n, e], i) =>
      h('button', { class: `lang-opt${c === S.lang ? ' sel' : ''}`, style: `animation-delay:${i * 18}ms`, onclick: () => chooseLang(c) }, h('b', {}, n), h('small', {}, e))));
  }
  $('#langSearch').addEventListener('input', (e) => renderLangGrid(e.target.value));
  let choosing = false;
  async function chooseLang(code) {
    if (choosing) return; choosing = true;
    try { await applyLang(code); } finally { choosing = false; }
  }
  async function applyLang(code) {
    S.lang = code;
    localStorage.setItem('pm_lang', code); localStorage.setItem('pm_lang_src', 'manual');
    document.cookie = `pm_lang=${code};path=/;max-age=31536000;samesite=lax`; // để trang giới thiệu cũng theo lựa chọn này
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
    pickLang(() => show(cur || 'home'), cur || 'home');
  });

  const langBack = () => { if (!langFrom || $('#langScreen').classList.contains('hidden')) return; const to = langFrom; afterPick = null; langFrom = null; show(to); };
  $('#langBack').onclick = langBack;
  addEventListener('keydown', (e) => { if (e.key === 'Escape') langBack(); });

  // ================= home & prejoin =================
  $('#createForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = { title: $('#crTitle').value.trim(), company: $('#crCompany').value.trim(), organizer: $('#crOrganizer').value.trim(), desc: $('#crDesc').value.trim() };
    if (!f.title) { $('#crTitle').value = ''; return $('#crTitle').reportValidity(); }
    const b = $('#btnCreate'); b.disabled = true;
    try {
      const { id, hostKey } = await createMeeting(f);
      localStorage.setItem('pm_company', f.company);
      history.pushState({}, '', `/r/${id}`);
      Object.assign(S, { roomId: id, hostKey, guestToken: null, roomInfo: { id, title: f.title, info: f } });
      if (!S.name) S.name = f.organizer;
      openPrejoin();
    } catch { toast(t('create.failed')); } finally { b.disabled = false; }
  };
  $('#crCompany').value = localStorage.getItem('pm_company') || ''; $('#crOrganizer').value = S.name;
  /** Công ty, người tổ chức, mô tả: hiện trước khi vào phòng và trong phòng */
  function drawInfo(el, i, editable) {
    const rows = [['create.company', i?.company], ['create.organizer', i?.organizer]].filter(([, v]) => v);
    el.replaceChildren(...rows.map(([k, v]) => h('div', {}, h('small', {}, t(k)), h('span', {}, v))), i?.desc ? h('p', {}, i.desc) : '',
      editable ? h('button', { type: 'button', class: 'link', onclick: editInfo }, t(rows.length || i?.desc ? 'create.edit' : 'create.add')) : '');
    el.classList.toggle('hidden', !el.childElementCount);
  }
  function editInfo() {
    const i = S.room?.info || {};
    const co = h('input', { class: 'field', maxlength: 80, value: i.company || '' }), or = h('input', { class: 'field', maxlength: 60, value: i.organizer || '' });
    const de = h('textarea', { class: 'field', rows: 4, maxlength: 600 }); de.value = i.desc || '';
    openSheet(t('create.edit'), h('label', { class: 'fl' }, t('create.company')), co, h('label', { class: 'fl' }, t('create.organizer')), or, h('label', { class: 'fl' }, t('create.desc')), de,
      h('button', { class: 'btn accent block', style: 'margin-top:14px', onclick: () => { socket.emit('room-settings', { info: { company: co.value, organizer: or.value, desc: de.value } }); closeSheet(); } }, t('common.save')));
  }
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
    drawInfo($('#pjInfo'), S.roomInfo?.info);
    $('#prejoin .kicker').classList.toggle('hidden', !!S.hostKey);
    $('#pjName').value = S.name;
    $$('[name=pjVoice]').forEach((r) => { r.checked = r.value === S.prefs.myVoice; });
    show('prejoin');
    if (!noHover()) setTimeout(() => $('#pjName').focus(), 80);
  }
  $('#prejoinForm').onsubmit = (e) => {
    e.preventDefault();
    S.name = $('#pjName').value.trim();
    S.prefs.myVoice = $('[name=pjVoice]:checked')?.value || 'f';
    savePrefs();
    localStorage.setItem('pm_name', S.name);
    socket.emit('hello', { did: S.did, name: S.name });
    connect();
  };

  // ================= join / lobby =================
  function connect() {
    socket.emit('join', { room: S.roomId, name: S.name, lang: S.lang, hostKey: S.hostKey, guestToken: S.guestToken, voice: S.prefs.myVoice, tz: Intl.DateTimeFormat().resolvedOptions().timeZone, prev: S.me?.id || null, vis: !document.hidden }, (res) => {
      S.knocking = !!res.waiting;
      if (res.error && res.error !== 'already') sessionStorage.removeItem('pm_in');
      if (res.error === 'notfound') return notice('err.notfoundTitle', 'err.notfound');
      if (res.error === 'locked') return notice('err.lockedTitle', 'err.locked');
      if (res.error === 'banned') return notice('err.kickedTitle', 'err.banned');
      if (res.error === 'already') return;
      if (res.error) return toast(res.error);
      if (res.waiting) {
        S.joined = false;
        $('#waitRoom').textContent = res.title || S.roomId;
        $('#waitTitle').textContent = t(res.rejoin ? 'wait.rejoinTitle' : 'wait.title');
        $('#waitDesc').textContent = t(res.rejoin ? 'wait.rejoinDesc' : 'wait.desc');
        $('#waitNoMod').classList.toggle('hidden', !!res.modsOnline);
        show('lobbyScreen');
        return;
      }
      enterApp(res);
    });
  }
  $('#btnCancelKnock').onclick = () => { S.knocking = false; socket.emit('cancel-knock'); show('prejoin'); };
  socket.on('admitted', ({ token }) => {
    S.guestToken = token; localStorage.setItem(`pm_guest_${S.roomId}`, token);
    toast(t('wait.admitted'));
    connect();
  });
  socket.on('denied', () => { S.knocking = false; notice('err.deniedTitle', 'err.denied'); });
  socket.on('kicked', ({ by }) => { S.joined = false; sessionStorage.removeItem('pm_in'); sessionStorage.removeItem('pm_call'); teardownCall(false); notice('err.kickedTitle', 'err.kicked', { by }); });
  socket.on('connect', () => {
    socket.emit('hello', { did: S.did, name: S.name });
    if (S.joined) { S.joined = false; S.back = true; connect(); } else if (S.knocking) connect();
  });
  // quay lại tab / mở lại màn hình iPad: nối lại ngay, không chờ hẹn giờ của trình duyệt
  function wake() {
    if (document.hidden) { if (S.joined) socket.emit('vis', { on: false }); return; }
    if (!socket.connected) { if (S.joined || S.knocking || !S.roomId) socket.connect(); } else if (S.joined) socket.emit('vis', { on: true });
  }
  document.addEventListener('visibilitychange', wake);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(resumeMedia, 300); });
  addEventListener('pageshow', () => setTimeout(resumeMedia, 300));
  let resuming = false;
  async function resumeMedia() {
    if (!S.inCall || resuming) return;
    resuming = true;
    try {
      if (!S.micTrack || S.micTrack.readyState === 'ended') {
        try {
          const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
          S.micTrack = st.getAudioTracks()[0]; S.micTrack.enabled = S.micOn;
          forEachPeer(applyLocalTracks); meters.delete(S.me?.id); watchLevel(S.me.id);
          if (S.micOn) { stopStt(); startStt(); }
        } catch { /* */ }
      }
      if (S.camOn && !S.screenOn && (!S.camRaw || S.camRaw.readyState === 'ended' || S.camRaw.muted)) {
        camStop();
        if (await camStart()) { forEachPeer(applyLocalTracks); refreshLocalVideo(); }
      }
      $$('#grid video, #rtcAudio audio').forEach((v) => v.srcObject && v.paused && v.play?.().catch(() => {}));
    } finally { resuming = false; }
  }
  addEventListener('pageshow', wake); addEventListener('online', wake); addEventListener('focus', wake);
  // đang họp thì giữ máy chủ không ngủ (gói miễn phí ngủ sau 15 phút không có lượt truy cập)
  setInterval(() => { if (S.joined) fetch('/healthz').catch(() => {}); }, 5 * 60e3);
  socket.on('disconnect', (reason) => { if (S.joined && reason !== 'io server disconnect' && reason !== 'io client disconnect') toast(t('toast.reconnecting'), { ms: 5000 }); });

  function enterApp(res) {
    const wasInCall = S.inCall, back = S.back; S.back = false;
    const unsent = back ? [...S.pending.values()] : [];
    const keepScroll = back && !isNearBottom() ? $('#messages').scrollTop : null;
    teardownCall(false);
    S.users.clear(); S.msgs.clear(); S.pending.clear(); S.lastMsg = null; S.caps.clear();
    S.me = res.self; S.session = res.session; S.room = res.room; S.joined = true;
    if (S.meeting?.id !== res.meeting?.id) S.minutes = null;
    S.meeting = res.meeting || null; S.quiz = res.quiz || {};
    S.ann = new Map(Object.entries(res.annotations || {}));
    if (res.guestToken) { S.guestToken = res.guestToken; localStorage.setItem(`pm_guest_${S.roomId}`, res.guestToken); }
    for (const u of res.users) S.users.set(u.id, u);
    S.lobby = res.lobby || [];
    S.lobby.forEach((w) => S.seenLobby.add(w.id));
    for (const m of res.messages) { S.msgs.set(m.id, m); if (m.dm) S.dmOpen.add(convOf(m)); }
    // tin gõ lúc mất mạng: giữ trên màn hình rồi gửi bù
    const have = new Set(res.messages.map((m) => m.cid).filter(Boolean));
    const resend = unsent.filter((m) => !have.has(m.cid));
    for (const m of resend) { m.from = S.me.id; S.pending.set(m.cid, m); S.msgs.set(m.id, m); }
    sessionStorage.setItem('pm_in', S.roomId);
    armBackGuard();
    if (S.conv !== 'group' && !S.dmOpen.has(S.conv) && !userByUid(S.conv)) S.conv = 'group';
    if (!back || $('#app').classList.contains('hidden')) show('app');
    if (!back && innerWidth <= 1200) $('#app').classList.add('no-panel');
    $('#roomCode').textContent = `#${S.roomId}`;
    applyMe();
    renderConv();
    renderRoom(); renderPeople(); renderPins(); renderFiles(); renderCallCard(); renderLobby();
    selectTab($('.seg button.active')?.dataset.tab || 'pins', false);
    rememberRoom();
    renderMinutes(S.minutes);
    S.tasks = res.tasks || []; renderTasks();
    renderCatchup(res.late || 0);
    renderClock();
    if (wasInCall || sessionStorage.getItem('pm_call') === S.roomId) joinCall();
    renderMeets();
    if (back) {
      if (keepScroll != null) $('#messages').scrollTop = keepScroll;
      for (const m of resend) if (m.type === 'text') pushText(m);
      window.PMAnn?.rejoin?.();
      window.PMDoc?.rejoin?.(() => { for (const [ev, p] of docQueue.splice(0)) socket.emit(ev, p); });
    }
  }
  // ---- Đồng hồ cuộc họp: đếm ngược, cảnh báo, chủ phòng gia hạn ----
  let clockTimer = null;
  function renderClock() {
    const endsAt = S.meeting?.endsAt || 0;
    const card = $('#clockCard'), pill = $('#clockPill');
    $('#clockExtend').classList.toggle('hidden', !amMod());
    if (!S.joined || !endsAt) {
      card.classList.add('hidden'); pill.classList.add('hidden');
      clearInterval(clockTimer); clockTimer = null; return;
    }
    card.classList.remove('hidden');
    const tick = () => {
      const left = Math.max(0, endsAt - Date.now());
      const mm = Math.floor(left / 60000), ss = Math.floor((left % 60000) / 1000);
      const txt = `${mm}:${String(ss).padStart(2, '0')}`;
      $('#clockTime').textContent = txt;
      pill.textContent = txt;
      const warn = left <= 60000, soon = left <= 5 * 60000;
      card.classList.toggle('warn', warn); card.classList.toggle('soon', soon && !warn);
      pill.classList.toggle('warn', warn); pill.classList.toggle('soon', soon && !warn);
      pill.classList.toggle('hidden', !S.inCall);
      if (left <= 0) { clearInterval(clockTimer); clockTimer = null; }
    };
    clearInterval(clockTimer); tick(); clockTimer = setInterval(tick, 1000);
  }
  $('#clockExtend').onclick = (e) => {
    const b = e.target.closest('[data-ext]'); if (!b || !amMod()) return;
    socket.emit('mod', { action: 'extend', value: Number(b.dataset.ext) });
    toast(t('meeting.extendSent', { n: b.dataset.ext }));
  };
  socket.on('meeting-clock', ({ endsAt, extended, leftSec, final }) => {
    if (!S.meeting) return;
    S.meeting.endsAt = endsAt || 0;
    renderClock();
    if (extended) toast(t('meeting.extended', { n: extended }));
    else if (leftSec != null) toast(t(final ? 'meeting.lastMinute' : 'meeting.timeWarn', { n: Math.max(1, Math.round(leftSec / 60)) }), { ms: 6000 });
  });
  function applyMe() {
    document.body.classList.toggle('is-mod', amMod());
    document.body.classList.toggle('is-host', S.me.role === 'host');
    $('#meName').textContent = S.me.name;
    $('#meSub').textContent = `${NATIVE[S.lang]} · ${t(S.prefs.myVoice === 'm' ? 'set.voiceM' : 'set.voiceF')}`;
    $('#meAvatar').style.background = S.me.color; $('#meAvatar').textContent = initials(S.me.name);
    $('#roleBadge').classList.toggle('hidden', !amMod());
    $('#roleBadge').textContent = S.me.role === 'host' ? t('role.host') : t('role.cohost');
    $('#roomTitle').disabled = !amMod();
    renderComposerLock();
  }
  function rerenderAll() {
    applyI18n(); applyMe(); renderRoom(); renderPeople(); renderCallCard(); renderLobby(); renderPins(); renderFiles();
    renderConv();
    updateStage(); applyVolumes(); renderRoles(); renderMinutes(S.minutes);
    cards.relang();
  }

  // ================= room & settings =================
  function renderRoom() {
    const title = S.room?.title || '';
    if (document.activeElement !== $('#roomTitle')) $('#roomTitle').value = title;
    drawInfo($('#roomInfo'), S.room?.info, amMod());
    renderChatTitle();
    $('#stageTitle').textContent = title || t('room.untitled');
    updateTabBadge();
  }
  $('#roomTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  $('#roomTitle').addEventListener('change', (e) => { if (e.target.value.trim()) socket.emit('room-settings', { title: e.target.value }); else { e.target.value = S.room?.title || ''; toast(t('create.titleReq')); } });
  socket.on('room', (room) => {
    const before = S.room?.settings || {};
    S.room = room; renderRoom(); fillSettings(); renderComposerLock(); updateStage(); rememberRoom();
    if ((room.changed || []).includes('allowPrivate')) { renderConvBar(); renderPeople(); }
    if (room.by !== S.me?.name) {
      const ch = room.changed || [];
      if (ch.includes('locked')) toast(t(room.settings.locked ? 'note.locked' : 'note.unlocked', { by: room.by }));
      if (ch.includes('allowShare') && !room.settings.allowShare && before.allowShare) toast(t('note.shareOff', { by: room.by }));
      if (ch.includes('allowChat') && before.allowChat !== room.settings.allowChat) toast(t(room.settings.allowChat ? 'note.chatOn' : 'note.chatOff', { by: room.by }));
      if (ch.includes('allowPrivate') && !room.settings.allowPrivate) toast(t('note.privateOff', { by: room.by }));
      if (ch.includes('spotlight') && room.spotlight) { const u = userByUid(room.spotlight); if (u) toast(t('note.spotlight', { by: room.by, name: u.uid === S.me.uid ? t('people.you') : u.name })); }
    }
  });

  function openSettings() { fillSettings(); renderRoles(); $('#settings').classList.remove('hidden'); }
  function closeModal() { $('#settings').classList.add('hidden'); }
  $('#btnSettings').onclick = openSettings;
  $('#settings').addEventListener('click', (e) => { if (e.target.id === 'settings' || e.target.closest('[data-close]')) closeModal(); });
  function fillSettings() {
    const p = S.prefs;
    $('#setTts').checked = p.tts; $('#setVoice').value = p.listen; $('#setMyVoice').value = p.myVoice || 'f'; $('#setOrigVol').value = p.origVol;
    $('#setRate').value = p.rate; $('#rateVal').textContent = `${(p.rate / 100).toFixed(2)}×`;
    $('#setShowOrig').checked = p.showOrig; $('#setSubSize').value = p.subSize;
    const s = S.room?.settings || {};
    $('#setLobby').checked = !!s.lobby; $('#setLock').checked = !!s.locked;
    $('#setUnmute').checked = !!s.allowUnmute; $('#setShare').checked = !!s.allowShare;
    $('#setChat').checked = s.allowChat !== false; $('#setPrivate').checked = s.allowPrivate !== false; $('#setAnnotate').checked = s.allowAnnotate !== false;
    if (document.activeElement !== $('#setContext')) $('#setContext').value = s.context || '';
    const tr = S.cfg.translate;
    $('#adminLink').classList.toggle('hidden', !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname));
    $('#engineInfo').textContent = t('set.engine', { fast: tr.fast, quality: tr.quality, tts: S.cfg.tts || t('set.browserVoice') });
  }
  function renderRoles() {
    const row = (title, key) => h('div', { class: 'role-row' }, h('b', {}, title), h('p', {}, t(key)));
    $('#rolesTable').replaceChildren(row(t('role.host'), 'roles.host'), row(t('role.cohost'), 'roles.mod'), row(t('role.guest'), 'roles.guest'));
  }
  const onPref = (id, key, conv = (x) => x) => $(id).addEventListener('change', (e) => {
    S.prefs[key] = conv(e.target.type === 'checkbox' ? e.target.checked : e.target.value); savePrefs(); applyPrefs();
  });
  onPref('#setTts', 'tts'); onPref('#setVoice', 'listen'); onPref('#setOrigVol', 'origVol', Number);
  onPref('#setRate', 'rate', Number); onPref('#setShowOrig', 'showOrig'); onPref('#setSubSize', 'subSize');
  $('#setRate').addEventListener('input', (e) => { $('#rateVal').textContent = `${(e.target.value / 100).toFixed(2)}×`; });
  $('#setMyVoice').addEventListener('change', (e) => {
    S.prefs.myVoice = e.target.value; savePrefs();
    if (S.joined) socket.emit('update-me', { voice: S.prefs.myVoice });
    if (S.me) applyMe();
  });
  $('#setOrigVol').addEventListener('input', (e) => { S.prefs.origVol = +e.target.value; applyVolumes(); });
  $('#btnTestVoice').onclick = () => {
    unlockAudio(); stopSpeech();
    const g = S.prefs.listen === 'speaker' ? (S.prefs.myVoice || 'f') : S.prefs.listen;
    speakItem({ text: t('set.testSample'), gender: g, slot: 0 });
  };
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
  hostSet('#setChat', 'allowChat'); hostSet('#setPrivate', 'allowPrivate'); hostSet('#setAnnotate', 'allowAnnotate');
  $('#btnSaveContext').onclick = () => { socket.emit('room-settings', { context: $('#setContext').value }); toast(t('toast.saved')); };
  $('#btnEndAll').onclick = () => { if (confirm(t('confirm.endAll'))) { socket.emit('mod', { action: 'endCall' }); closeModal(); } };
  $('#notesOrig').onchange = (e) => { S.prefs.showOrig = e.target.checked; savePrefs(); applyPrefs(); };

  // ================= lobby (chủ phòng / điều phối viên) =================
  const knockToasts = new Map();
  socket.on('lobby', (list) => {
    S.lobby = list;
    // người đã được duyệt / từ chối / rời đi: đóng thông báo gõ cửa của họ
    for (const [id, close] of knockToasts) if (!list.some((w) => w.id === id)) { close(); knockToasts.delete(id); }
    for (const w of list) {
      if (S.seenLobby.has(w.id)) continue;
      S.seenLobby.add(w.id);
      if (amMod()) { beep(); setTimeout(() => beep(1175), 180); }
    }
    renderLobby();
  });
  function renderLobby() {
    const vis = amMod() && S.lobby.length > 0;
    $('#lobbyCard').classList.toggle('hidden', !vis);
    $('#lobbyCount').textContent = S.lobby.length;
    $('#lobbyList').replaceChildren(...S.lobby.map((w) => h('li', {},
      avatar({ name: w.name, color: '#64748b' }, 'sm'),
      h('span', { class: 'nm' }, w.name, h('small', {}, NATIVE[w.lang] || w.lang, w.rejoin ? h('em', { class: 'tag-rejoin' }, ` · ${t('lobby.rejoin')}`) : '')),
      h('button', { class: 'yes', title: t('lobby.admit'), html: icon('check'), onclick: () => socket.emit('mod', { action: 'admit', target: w.id }) }),
      h('button', { class: 'no', title: t('lobby.deny'), html: icon('x'), onclick: () => socket.emit('mod', { action: 'deny', target: w.id }) }),
    )));
    const badge = $('#mnav [data-m=people] .badge');
    badge.classList.toggle('hidden', !vis); badge.textContent = S.lobby.length;
    $('#cPeople').classList.toggle('alert', vis);
    renderLobbyBar(); updateTabBadge();
  }
  // Thanh thông báo luôn hiện (cả khi đang họp video, trên điện thoại) cho tới khi chủ phòng duyệt hết
  function renderLobbyBar() {
    const bar = $('#lobbyBar');
    const vis = !!S.me && amMod() && S.lobby.length > 0;
    bar.classList.toggle('hidden', !vis);
    if (!vis) return bar.replaceChildren();
    const act = (action, target) => () => socket.emit('mod', { action, target });
    const rows = S.lobby.slice(0, 4).map((w) => h('div', { class: 'lb-row' },
      avatar({ name: w.name, color: '#64748b' }, 'sm'),
      h('span', { class: 'lb-name' }, t(w.rejoin ? 'lobby.knockAgain' : 'lobby.knock', { name: w.name, lang: NATIVE[w.lang] || w.lang })),
      h('button', { class: 'btn sm accent', onclick: act('admit', w.id) }, t('lobby.admit')),
      h('button', { class: 'btn sm', onclick: act('deny', w.id) }, t('lobby.deny')),
    ));
    const head = h('div', { class: 'lb-head' }, h('span', { class: 'dot-pulse' }), h('b', {}, `${t('lobby.requests')} (${S.lobby.length})`),
      S.lobby.length > 1 ? h('button', { class: 'btn sm accent', onclick: act('admit', '*') }, t('lobby.admitAll')) : '');
    const more = S.lobby.length > 4 ? h('div', { class: 'lb-more' }, `+${S.lobby.length - 4}`) : '';
    bar.replaceChildren(head, ...rows, more);
  }
  $('#btnAdmitAll').onclick = () => socket.emit('mod', { action: 'admit', target: '*' });
  let audioCtx;
  function beep(freq = 880) {
    try {
      audioCtx ||= new AudioContext();
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = freq; g.gain.setValueAtTime(0.08, audioCtx.currentTime); g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.35);
      o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.35);
    } catch { /* */ }
  }

  // ================= people =================
  socket.on('user-joined', (u) => { S.users.set(u.id, u); renderPeople(); renderCallCard(); renderConvBar(); renderComposerLock(); });
  socket.on('user-left', ({ id }) => { removeTile(id); S.users.delete(id); renderHandBar(); renderPeople(); renderCallCard(); updateStage(); renderConvBar(); renderComposerLock(); });
  socket.on('user-updated', (u) => {
    const old = S.users.get(u.id);
    S.users.set(u.id, u);
    if (u.id === S.me?.id) {
      const roleChanged = S.me.role !== u.role; S.me = u;
      S.micLocked = !!u.micLocked; refreshControls();
      if (roleChanged) { applyMe(); renderLobby(); toast(t(isMod(u) ? 'note.madeCohost' : 'note.removedCohost')); }
    }
    if (S.inCall && u.id !== S.me.id) {
      if (!u.inCall) removeTile(u.id);
      else if (SFU.on) { addTile(u.id); sfuSync(u.id); }
      else { addTile(u.id); if (S.callReady && iLead(u.id) && !S.peers.has(u.id)) createPeer(u.id, true); }
    }
    if (old && !old.inCall && u.inCall && u.id !== S.me.id && !S.inCall) toast(t('call.someoneJoined', { name: u.name }), { actions: [[t('call.join'), joinCall, 'accent']] });
    if (old && !old.hand && u.hand && u.id !== S.me.id && !S.inCall) toast(t('call.handRaised', { name: u.name }));
    renderHandBar();
    updateTile(u.id); renderPeople(); renderCallCard(); updateStage(); applyVolumes();
  });
  socket.on('note', ({ kind, name, by, text }) => { if (kind === 'kicked') toast(t('note.kicked', { name, by })); else if (kind === 'admin' && text) { beep(); toast(`📢 ${by}: ${text}`, { ms: 15000 }); } });

  function renderPeople() {
    const ul = $('#people'); ul.innerHTML = '';
    const rank = (u) => (u.role === 'host' ? 0 : u.role === 'cohost' ? 1 : 2);
    const list = [...S.users.values()].sort((a, b) => rank(a) - rank(b) || (b.inCall - a.inCall) || a.joinedAt - b.joinedAt);
    for (const u of list) {
      const st = h('span', { class: 'st' });
      if (u.hand) st.append(h('span', { class: 'ic-hand', html: icon('hand') }));
      if (S.localMuted.has(u.uid)) st.append(h('span', { class: 'ic-off', title: t('menu.localMuted'), html: icon('volumeX') }));
      if (u.inCall) {
        st.append(h('span', { class: u.mic ? 'ic-ok' : 'ic-off', html: icon(u.micLocked ? 'lock' : u.mic ? 'mic' : 'micOff') }));
        if (u.screen) st.append(h('span', { class: 'ic-ok', html: icon('screen') }));
      }
      const me = u.id === S.me?.id;
      const li = h('li', { class: u.away ? 'away' : '', onclick: (e) => { if (!me && !e.target.closest('button')) openUserMenu(u, li); } },
        me ? avatar(u) : huMark(avatar(u), u.id),
        h('span', { class: 'nm', 'data-hu': me ? null : u.id }, me ? `${u.name} (${t('people.you')})` : u.name,
          isMod(u) ? h('span', { class: `tag-role ${u.role}` }, u.role === 'host' ? t('role.host') : t('role.cohost')) : null,
          h('small', {}, `${NATIVE[u.lang] || u.lang} · ${u.voice === 'm' ? '♂' : '♀'}${u.away ? ` · ${t('people.away')}` : ''}`)),
        st,
        !me && dmAllowed(u) ? h('button', { class: `icon-btn sm dm-btn${S.unread.get(u.uid) ? ' has' : ''}`, title: t('dm.with', { name: u.name }), html: icon('chat'), onclick: (e) => { e.stopPropagation(); closeDrawers(); openConv(u.uid); } }) : null,
        !me ? h('button', { class: 'icon-btn sm more', title: t('people.actions'), html: icon('more'), onclick: (e) => openUserMenu(u, e.currentTarget) }) : null,
      );
      ul.append(li);
    }
    $('#peopleCount').textContent = S.users.size;
    $('#stageCount').textContent = `${[...S.users.values()].filter((u) => u.inCall).length} / ${S.users.size}`;
    const langs = [...new Set([...S.users.values()].map((u) => u.lang))];
    $('#langChips').replaceChildren(...langs.map((l) => h('span', { class: l === S.lang ? 'mine' : '' }, NATIVE[l] || l)));
  }

  // menu thao tác với thành viên
  // ================= Rê chuột vào tên người: thẻ thao tác nhanh (nhắn riêng, gắn thẻ…) =================
  const findUser = (k) => S.users.get(k) || [...S.users.values()].find((x) => x.uid === k);
  const hc = { el: null, t: null, hide: null, key: null };
  function hideHoverCard() { clearTimeout(hc.t); hc.el?.remove(); hc.el = null; hc.key = null; }
  function showHoverCard(u, anchor) {
    hideHoverCard();
    const lang = NATIVE[u.lang] || u.lang;
    const act = (ic, label, fn, cls = '') => h('button', { class: `hc-btn ${cls}`, onclick: (e) => { e.stopPropagation(); hideHoverCard(); fn(); } }, h('span', { html: icon(ic) }), label);
    const canDm = dmAllowed(u);
    const card = h('div', { class: 'hover-card glass', onmouseenter: () => clearTimeout(hc.hide), onmouseleave: () => { hc.hide = setTimeout(hideHoverCard, 220); } },
      h('div', { class: 'hc-top' }, avatar(u),
        h('div', { class: 'hc-tx' }, h('b', {}, u.name, isMod(u) ? h('span', { class: `tag-role ${u.role}` }, u.role === 'host' ? t('role.host') : t('role.cohost')) : null),
          h('small', {}, [lang, u.inCall ? t('hc.inCall') : t('hc.online')].filter(Boolean).join(' · ')))),
      h('div', { class: 'hc-acts' },
        canDm ? act('chat', t('hc.dm'), () => { closeDrawers(); openConv(u.uid); }, 'primary') : h('small', { class: 'hc-off' }, t('hc.dmOff')),
        act('at', t('menu.mention'), () => { closeDrawers(); insertMention(u); }),
        act('more', t('hc.more'), () => openUserMenu(u, anchor))));
    document.body.append(card);
    const r = anchor.getBoundingClientRect(), cw = card.offsetWidth, ch = card.offsetHeight;
    let x = Math.min(innerWidth - cw - 8, Math.max(8, r.left));
    let y = r.bottom + 6; if (y + ch > innerHeight - 8) y = Math.max(8, r.top - ch - 6);
    card.style.left = `${x}px`; card.style.top = `${y}px`;
    hc.el = card; hc.key = anchor;
  }
  document.addEventListener('mouseover', (e) => {
    if (noHover()) return;
    const a = e.target.closest?.('[data-hu]');
    if (!a) return;
    clearTimeout(hc.hide);
    if (hc.key === a) return;
    clearTimeout(hc.t);
    hc.t = setTimeout(() => { const u = findUser(a.dataset.hu); if (u && u.id !== S.me?.id && a.isConnected) showHoverCard(u, a); }, 350);
  });
  document.addEventListener('mouseout', (e) => {
    const a = e.target.closest?.('[data-hu]');
    if (!a || a.contains(e.relatedTarget)) return;
    clearTimeout(hc.t);
    if (hc.key === a) hc.hide = setTimeout(hideHoverCard, 220);
  });
  addEventListener('scroll', () => hc.el && hideHoverCard(), true);

  function openUserMenu(u, anchor) {
    const s = S.room?.settings || {};
    const items = [[icon('at'), t('menu.mention'), () => { closeDrawers(); insertMention(u); }]];
    if (s.allowPrivate !== false || amMod() || isMod(u)) items.push([icon('chat'), t('menu.dm'), () => { closeDrawers(); openConv(u.uid); }]);
    if (u.inCall || S.inCall) {
      const lm = S.localMuted.has(u.uid);
      items.push([icon(lm ? 'speaker' : 'volumeX'), t(lm ? 'menu.localUnmute' : 'menu.localMute'), () => toggleLocalMute(u)]);
      if (S.inCall && u.inCall) items.push([icon('pin'), t(S.spotlight === u.id ? 'menu.unspotMe' : 'menu.spotMe'), () => { S.spotlight = S.spotlight === u.id ? null : u.id; updateStage(); }]);
    }
    const canModerate = amMod() && u.role !== 'host' && (S.me.role === 'host' || u.role !== 'cohost');
    if (amMod() && u.inCall) {
      items.push('hr');
      const spotAll = S.room?.spotlight === u.uid;
      items.push([icon('pin'), t(spotAll ? 'menu.unspotAll' : 'menu.spotAll'), () => mod('spotlight', spotAll ? null : u.id)]);
    }
    if (canModerate) {
      if (!(amMod() && u.inCall)) items.push('hr');
      if (u.inCall) {
        if (u.mic) items.push([icon('micOff'), t('menu.mute'), () => mod('mute', u.id, false)]);
        if (!u.micLocked) items.push([icon('lock'), t('menu.muteLock'), () => mod('mute', u.id, true)]);
        else items.push([icon('mic'), t('menu.allowUnmute'), () => mod('unlockMic', u.id)]);
        if (!u.mic) items.push([icon('mic'), t('menu.askUnmute'), () => { mod('askUnmute', u.id); toast(t('toast.asked', { name: u.name })); }]);
        if (u.cam) items.push([icon('videoOff'), t('menu.stopCam'), () => mod('stopCam', u.id)]);
        if (u.screen) items.push([icon('screen'), t('menu.stopScreen'), () => mod('stopScreen', u.id)]);
        if (u.hand) items.push([icon('hand'), t('menu.lowerHand'), () => mod('lowerHand', u.id)]);
        if (!u.floor && !isMod(u)) items.push([icon('mic'), t('hand.give'), () => mod('giveFloor', u.id)]);
        items.push([icon('phoneOff'), t('menu.removeFromCall'), () => mod('removeFromCall', u.id)]);
      }
      if (!isMod(u)) items.push([icon('mic'), t(u.speaker ? 'hand.unspeaker' : 'hand.speaker'), () => mod('speaker', u.id, !u.speaker)]);
      if (S.me.role === 'host') items.push([icon('crown'), t(u.role === 'cohost' ? 'menu.removeCohost' : 'menu.makeCohost'), () => mod('cohost', u.id, u.role !== 'cohost')]);
      items.push('hr');
      items.push([icon('userX'), t('menu.kick'), () => { if (confirm(t('confirm.kick', { name: u.name }))) mod('kick', u.id); }, 'bad']);
    }
    openMenu(items, anchor, u.name);
  }
  function openMenu(items, anchor, title) {
    const m = $('#menu');
    m.replaceChildren(
      title ? h('div', { class: 'menu-title' }, title) : '',
      ...items.map((it) => (it === 'hr' ? h('hr') : h('button', { class: it[3] || '', onclick: () => { closeMenu(); it[2](); } }, h('span', { html: it[0] }), it[1]))));
    m.classList.remove('hidden');
    m.classList.toggle('sheet-mode', isMobile());
    if (isMobile()) { m.style.top = ''; m.style.left = ''; $('#scrim').classList.remove('hidden'); $('#scrim').classList.add('for-menu'); return; }
    const r = anchor.getBoundingClientRect();
    const top = Math.min(r.bottom + 6, innerHeight - m.offsetHeight - 10);
    m.style.top = `${Math.max(10, top)}px`;
    m.style.left = `${Math.max(10, Math.min(r.left, innerWidth - m.offsetWidth - 10))}px`;
  }
  function closeMenu() {
    $('#menu').classList.add('hidden');
    if ($('#scrim').classList.contains('for-menu')) { $('#scrim').classList.remove('for-menu'); if (!$('#sidebar').classList.contains('open')) $('#scrim').classList.add('hidden'); }
  }
  document.addEventListener('mousedown', (e) => { if (!e.target.closest?.('#menu') && !e.target.closest('.more') && !e.target.closest('#people li') && !e.target.closest('#cMore, #btnCards, #cCards, #btnAttach')) closeMenu(); });
  const mod = (action, target, value) => socket.emit('mod', { action, target, value });
  $('#btnMuteAll').onclick = () => {
    openMenu([
      [icon('micOff'), t('menu.muteAllSoft'), () => { mod('muteAll', null, false); toast(t('toast.mutedAll')); }],
      [icon('lock'), t('menu.muteAllLock'), () => { mod('muteAll', null, true); toast(t('toast.mutedAll')); }],
      [icon('hand'), t('menu.lowerAll'), () => mod('lowerAll')],
    ], $('#btnMuteAll'));
  };
  function toggleLocalMute(u) {
    if (S.localMuted.has(u.uid)) S.localMuted.delete(u.uid); else S.localMuted.add(u.uid);
    toast(t(S.localMuted.has(u.uid) ? 'toast.localMuted' : 'toast.localUnmuted', { name: u.name }));
    applyVolumes(); renderPeople(); updateTile(u.id);
  }

  // ================= sidebar / panel / drawers =================
  function renderCallCard() {
    const inCall = [...S.users.values()].filter((u) => u.inCall);
    const live = inCall.length > 0;
    $('#callCard').classList.toggle('live', live);
    $('#callStatus').textContent = S.inCall ? t('call.youIn') : live ? t('call.live', { n: inCall.length }) : t('call.none');
    $('#callSub').textContent = live ? inCall.map((u) => u.name).join(', ') : t('call.sub');
    $('#callAvatars').replaceChildren(...inCall.slice(0, 6).map((u) => avatar(u, 'sm')));
    const label = S.inCall ? t('call.open') : live ? t('call.join') : t('call.start');
    $('#btnCall').textContent = label;
    $('#btnCall').classList.toggle('accent', live);
    $('#callTopLabel').textContent = S.inCall ? t('call.inShort') : live ? t('call.join') : t('call.short');
    $('#mnav [data-m=call]').classList.toggle('live', live);
  }
  $('#btnInvite').onclick = openInvite;
  function openInvite() {
    closeDrawers();
    const url = `${location.origin}/r/${S.roomId}`;
    const list = h('div', { class: 'invite-list' }, h('div', { class: 'empty-mini' }, t('invite.loading')));
    openSheet(t('invite.title'),
      h('p', { class: 'lead sm' }, t('invite.linkHint')),
      h('div', { class: 'row' }, h('input', { class: 'field mono', value: url, readonly: '', onfocus: (e) => e.target.select() }),
        h('button', { class: 'btn accent', onclick: async () => { try { await navigator.clipboard.writeText(url); toast(t('toast.copied')); } catch { prompt(t('room.invite'), url); } } }, h('span', { html: icon('link') }), t('invite.copy'))),
      navigator.share ? h('button', { class: 'btn block', onclick: () => navigator.share({ title: S.room?.title || 'PolyMeet', url }).catch(() => {}) }, h('span', { html: icon('share') }), t('invite.share')) : '',
      h('h4', {}, t('invite.online')),
      h('p', { class: 'hint' }, t(amMod() ? 'invite.onlineHintMod' : 'invite.onlineHint')),
      list);
    socket.emit('contacts', null, (people = []) => {
      list.replaceChildren(...(people.length ? people.map((p) => {
        const btn = h('button', { class: 'btn sm accent', onclick: () => {
          btn.disabled = true;
          socket.emit('invite', { did: p.did }, (r) => {
            if (r?.ok) { btn.textContent = t('invite.sent'); btn.classList.remove('accent'); } else { btn.disabled = false; toast(t('invite.failed')); }
          });
        } }, t('invite.send'));
        return h('div', { class: 'invite-row' }, avatar({ name: p.name, color: '#8e8e93' }, 'sm'), h('span', { class: 'nm' }, p.name, h('small', {}, t('invite.isOnline'))), btn);
      }) : [h('div', { class: 'empty-mini' }, t('invite.none'))]));
    });
  }
  // Chủ phòng gửi email lịch họp cho thành viên (kèm .ics nhắc lịch)
  $('#btnSchedule').onclick = () => {
    closeDrawers();
    if (!S.hostKey) return toast(t('schedule.hostOnly'));
    const now = new Date(Date.now() + 3600e3 - new Date().getTimezoneOffset() * 60e3);
    const dtVal = now.toISOString().slice(0, 16);
    const emails = h('textarea', { class: 'field', rows: '3', placeholder: t('schedule.emailsPh') });
    const when = h('input', { class: 'field', type: 'datetime-local', value: dtVal });
    const dur = h('input', { class: 'field', type: 'number', min: '0', max: '1440', value: String(S.meeting?.limitMin || 60), style: 'width:120px' });
    const note = h('textarea', { class: 'field', rows: '2', placeholder: t('schedule.notePh') });
    const phones = h('textarea', { class: 'field', rows: '2', placeholder: t('schedule.phonesPh') });
    const remind = h('select', { class: 'field' }, ...[[0, 'schedule.rNone'], [15, 'schedule.r15'], [30, 'schedule.r30'], [60, 'schedule.r60'], [1440, 'schedule.r1d']].map(([v, k]) => h('option', { value: v, selected: v === 30 ? '' : null }, t(k))));
    const status = h('div', { class: 'err', style: 'min-height:16px' });
    const send = h('button', { class: 'btn accent block' }, h('span', { html: icon('mail') }), t('schedule.send'));
    send.onclick = async () => {
      const list = emails.value.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
      const tels = phones.value.split(/[,;\n]+/).map((x) => x.replace(/[^\d+]/g, '')).filter((x) => x.length >= 9);
      if (!list.length && !tels.length) { status.textContent = t('schedule.needEmail'); return; }
      send.disabled = true; status.className = 'err'; status.textContent = t('schedule.sending');
      try {
        const r = await fetch(`/api/room/${S.roomId}/invite-email`, { method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ hostKey: S.hostKey, emails: list, phones: tels, remindMin: Number(remind.value) || 0, when: when.value ? new Date(when.value).getTime() : Date.now() + 3600e3, durationMin: Number(dur.value) || 0, note: note.value, lang: S.lang }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'error');
        toast(t('schedule.sent', { n: j.sent }));
        closeSheet();
      } catch (x) { send.disabled = false; status.textContent = x.message === 'error' ? t('schedule.failed') : x.message; }
    };
    openSheet(t('schedule.title'),
      h('p', { class: 'lead sm' }, t('schedule.lead')),
      h('label', { class: 'fl' }, t('schedule.emails')), emails,
      h('div', { class: 'row' }, h('div', {}, h('label', { class: 'fl' }, t('schedule.when')), when), h('div', {}, h('label', { class: 'fl' }, t('schedule.dur')), dur)),
      h('label', { class: 'fl' }, t('schedule.phones')), phones,
      S.cfg?.zalo ? '' : h('p', { class: 'hint' }, t('schedule.noZalo')),
      h('label', { class: 'fl' }, t('schedule.remind')), remind,
      h('label', { class: 'fl' }, t('schedule.note')), note,
      status, send);
  };
  // ================= Cuộc họp của tôi: cột bên phải, báo khi được nhắc tên =================
  S.meets = [];
  const otherMeets = () => S.meets.filter((m) => !(S.joined && m.id === S.roomId));
  const meetPings = () => otherMeets().reduce((a, m) => a + m.n, 0);
  const canEnter = (id) => localStorage.getItem(`pm_host_${id}`) || localStorage.getItem(`pm_guest_${id}`);
  function openMeet(m) {
    if (S.joined && m.id === S.roomId) return toggleMeets(false);
    const url = `/r/${m.id}`;
    if (S.inCall && !standalone()) { window.open(url, '_blank'); toggleMeets(false); return; } // đang gọi: mở tab mới để không đứt cuộc gọi
    if (S.inCall && !confirm(t('meets.callLeave'))) return; // ứng dụng đã cài không có tab
    if (canEnter(m.id)) sessionStorage.setItem('pm_in', m.id);
    location.href = url;
  }
  const toggleMeets = (on) => document.body.classList.toggle('meets-open', on);
  function renderMeets() {
    const others = otherMeets();
    const scr = $$('.screen').find((s) => !s.classList.contains('hidden'))?.id;
    const on = others.length > 0 && (scr === 'app' || scr === 'home');
    // màn hình vừa: nhường chỗ cho cột cuộc họp, cột Ghim/File mở lại bằng nút như thường
    if (on && !document.body.classList.contains('has-meets') && innerWidth >= 1280 && innerWidth < 1600) $('#app').classList.add('no-panel');
    document.body.classList.toggle('has-meets', on);
    if (!on) toggleMeets(false);
    const n = meetPings();
    $('#meetFab').classList.toggle('hidden', !on);
    $('#meetFab .n').textContent = n || S.meets.length; $('#meetFab').classList.toggle('ping', n > 0);
    $('#meetCount').textContent = S.meets.length;
    $('#meetList').replaceChildren(...S.meets.map((m) => {
      const here = S.joined && m.id === S.roomId, title = m.title || t('room.untitled');
      const ping = !here && m.n > 0;
      return h('li', { class: `${here ? 'here' : ''}${ping ? ' ping' : ''}`, title: ping ? t(m.kind === 'dm' ? 'meets.dm' : 'meets.named', { by: m.by }) : title, onclick: (e) => { if (!e.target.closest('.x')) openMeet(m); } },
        h('span', { class: 'mk' }, initials(title), ping ? h('i', { class: 'badge' }, m.n > 9 ? '9+' : m.n) : ''),
        h('div', { class: 'tx' }, h('b', {}, title),
          ping ? h('small', { class: 'call' }, t(m.kind === 'dm' ? 'meets.dm' : 'meets.named', { by: m.by }))
            : h('small', {}, `${t(m.host ? 'meets.mine' : 'meets.invited')} · ${t(here ? 'meets.here' : m.live ? 'meets.tab' : 'meets.away')}`),
          h('small', {}, t('meets.people', { n: m.count }))),
        !here && !m.live ? h('button', { class: 'icon-btn sm x', title: t('room.leave'), html: icon('x'), onclick: () => { if (confirm(t('meets.leaveAsk', { title }))) socket.emit('leave-other', { room: m.id }); } }) : '');
    }));
    updateTabBadge();
  }
  $('#meetFab').onclick = () => toggleMeets(!document.body.classList.contains('meets-open'));
  $('#meetClose').onclick = () => toggleMeets(false);
  socket.on('my-rooms', (list) => {
    const before = new Map(S.meets.map((m) => [m.id, m.n]));
    S.meets = list || [];
    for (const m of otherMeets()) {
      if (m.n > (before.get(m.id) || 0) && !document.hidden) {
        beep(1046);
        toast(`${m.title || t('room.untitled')}: ${t(m.kind === 'dm' ? 'meets.dm' : 'meets.named', { by: m.by })}`, { ms: 9000, actions: [[t('dm.view'), () => openMeet(m), 'accent']] });
      }
    }
    renderMeets();
  });
  socket.on('invited', ({ room, title, by, token }) => {
    if (room === S.roomId && S.joined) return;
    if (token) localStorage.setItem(`pm_guest_${room}`, token);
    const url = `/r/${room}`;
    beep(660); setTimeout(() => beep(990), 180);
    const name = title || `#${room}`;
    toast(t('invite.got', { by, title: name }), {
      ms: 45000,
      actions: S.joined
        ? [[t('invite.newTab'), () => window.open(url, '_blank'), 'accent'], [t('invite.switch'), () => { if (token || canEnter(room)) sessionStorage.setItem('pm_in', room); location.href = url; }], [t('invite.later'), () => {}]]
        : [[t('common.join'), () => { location.href = url; }, 'accent'], [t('invite.later'), () => {}]],
    });
  });
  function leaveRoom() {
    sessionStorage.removeItem('pm_in');
    socket.emit('leave-room');
    teardownCall(true); S.joined = false;
    setTimeout(() => socket.disconnect(), 50);
  }
  const goHome = () => setTimeout(() => { location.href = '/app'; }, 150);
  $('#btnLeaveRoom').onclick = () => leaveDialog();
  /** Rời phòng: hỏi có muốn nhận biên bản cuộc họp qua email không */
  function leaveDialog() {
    const mail = !!S.meeting?.mail;
    const leave = () => { closeSheet(); leaveRoom(); goHome(); };
    openSheet(t('leave.title'),
      h('p', { class: 'lead sm' }, t(amMod() ? 'confirm.leaveRoom' : 'confirm.leaveRoomGuest')),
      mail ? h('div', { class: 'mail-ask' }, h('span', { class: 'ic', html: icon('mail') }), h('span', {}, t('mail.ask'))) : '',
      h('div', { class: 'col-btns' },
        mail ? h('button', { class: 'btn accent block', onclick: () => emailForm(leave) }, h('span', { html: icon('mail') }), t('mail.yes')) : '',
        h('button', { class: `btn block${mail ? '' : ' accent'}`, onclick: leave }, t(mail ? 'mail.noLeave' : 'room.leave')),
        S.me?.role === 'host' ? h('button', { class: 'btn block danger', onclick: () => { if (confirm(t('meeting.endConfirm'))) { socket.emit('mod', { action: 'endMeeting' }); S.endedByMe = true; } } }, t('meeting.endAll')) : '',
        h('button', { class: 'btn block ghost', 'data-close': '' }, t('common.cancel'))));
  }
  /** Ô nhập email; gửi đăng ký nhận biên bản (gửi khi cuộc họp kết thúc) */
  function emailForm(after) {
    const meeting = S.meeting, uid = S.me?.uid, lang = S.lang, roomId = S.roomId;
    const inp = h('input', { class: 'field', type: 'email', inputmode: 'email', autocomplete: 'email', required: '', placeholder: 'name@example.com', value: localStorage.getItem('pm_email') || '' });
    const err = h('p', { class: 'hint err hidden' });
    const btn = h('button', { class: 'btn accent block', type: 'submit' }, h('span', { html: icon('send') }), t('mail.send'));
    const form = h('form', { class: 'mail-form', onsubmit: async (e) => {
      e.preventDefault();
      const email = inp.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email)) { err.textContent = t('mail.bad'); err.classList.remove('hidden'); return; }
      btn.disabled = true; err.classList.add('hidden');
      try {
        const r = await fetch('/api/minutes/email', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ room: roomId, meeting: meeting.id, mkey: meeting.mkey, uid, email, lang }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || 'fail');
        localStorage.setItem('pm_email', email);
        const msg = t(j.when === 'now' ? 'mail.sentNow' : 'mail.queued', { email });
        toast(msg, { ms: 6000 }); sessionStorage.setItem('pm_flash', msg);
        S.onSheetClose = null; after();
      } catch (x) {
        btn.disabled = false;
        err.textContent = t(x.message === 'nomail' ? 'mail.notSetup' : x.message === 'rate' ? 'mail.rate' : x.message === 'email' ? 'mail.bad' : 'mail.fail');
        err.classList.remove('hidden');
      }
    } }, h('label', { class: 'lbl' }, t('mail.label')), inp, err, btn, h('button', { class: 'btn block ghost', type: 'button', onclick: () => { S.onSheetClose = null; after(); } }, t('mail.skip')));
    openSheet(t('mail.title'), h('p', { class: 'lead sm' }, t('mail.desc')), form);
    setTimeout(() => inp.focus(), 60);
  }
  // Chủ phòng kết thúc cuộc họp: mọi người được hỏi có muốn nhận biên bản qua email
  socket.on('meeting-ended', ({ by }) => {
    S.joined = false; teardownCall(true);
    S.onSheetClose = () => goHome();
    const finish = () => { closeSheet(); goHome(); };
    if (!S.meeting?.mail) {
      openSheet(t('meeting.endedTitle'), h('p', { class: 'lead sm' }, t('meeting.ended', { by })), h('button', { class: 'btn accent block', onclick: finish }, t('common.ok')));
      return;
    }
    openSheet(t('meeting.endedTitle'),
      h('p', { class: 'lead sm' }, t(S.endedByMe ? 'meeting.endedMe' : 'meeting.ended', { by })),
      h('div', { class: 'mail-ask' }, h('span', { class: 'ic', html: icon('mail') }), h('span', {}, t('mail.ask'))),
      h('div', { class: 'col-btns' },
        h('button', { class: 'btn accent block', onclick: () => { S.onSheetClose = () => goHome(); emailForm(finish); } }, h('span', { html: icon('mail') }), t('mail.yes')),
        h('button', { class: 'btn block', onclick: finish }, t('mail.no'))));
  });
  function openDrawer() { $('#sidebar').classList.add('open'); $('#scrim').classList.remove('hidden'); }
  function closeDrawers() { $('#sidebar').classList.remove('open'); $('#scrim').classList.add('hidden'); closeMenu(); if (isMobile() || S.inCall || innerWidth <= 1200) $('#app').classList.add('no-panel'); setNav('chat'); }
  $('#btnMenu').onclick = openDrawer;
  $('#scrim').onclick = closeDrawers;
  $$('[data-close-drawer]').forEach((b) => { b.onclick = closeDrawers; });

  const TABS = ['pins', 'files', 'notes'];
  function selectTab(tab, animate = true) {
    const i = Math.max(0, TABS.indexOf(tab));
    $$('#seg button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
    const track = $('#track');
    if (!animate) track.style.transition = 'none';
    const rtl = document.documentElement.dir === 'rtl' ? 1 : -1;
    track.style.transform = `translateX(${(rtl * i * 100) / TABS.length}%)`;
    $('.seg-ind').style.transform = `translateX(${-rtl * i * 100}%)`;
    $$('.pane').forEach((p) => p.classList.toggle('active', p.dataset.pane === tab));
    if (!animate) requestAnimationFrame(() => (track.style.transition = ''));
    if (tab === 'notes' && S.joined) loadMinutes(false);
  }
  $$('#seg button').forEach((b) => (b.onclick = () => selectTab(b.dataset.tab)));
  function openPanel(tab) { $('#app').classList.remove('no-panel'); if (tab) selectTab(tab); }
  $('#closePanel').onclick = () => { $('#app').classList.add('no-panel'); setNav('chat'); };
  $('#btnPanel').onclick = () => ($('#app').classList.contains('no-panel') ? openPanel() : $('#app').classList.add('no-panel'));

  // thanh điều hướng điện thoại
  function setNav(k) { $$('#mnav button').forEach((b) => b.classList.toggle('on', b.dataset.m === k)); }
  $$('#mnav button').forEach((b) => (b.onclick = () => {
    const k = b.dataset.m;
    closeMenu();
    if (k === 'chat') { closeDrawers(); }
    if (k === 'people') { $('#app').classList.add('no-panel'); openDrawer(); setNav('people'); }
    if (k === 'call') { closeDrawers(); callBtn(); }
    if (k === 'files') { $('#sidebar').classList.remove('open'); $('#scrim').classList.add('hidden'); openPanel('files'); setNav('files'); }
  }));

  // ================= chat: cuộc trò chuyện (nhóm / nhắn riêng) =================
  const QUICK = ['👍', '❤️', '😂', '🎉'];
  const translating = new Set();
  const convOf = (m) => (m.dm ? m.dm.find((x) => x !== S.me?.uid) || m.dm[0] : 'group');
  const srcOf = (m) => m.src || m.lang; // tiếng thật của tin nhắn (có thể khác ngôn ngữ người gửi đã chọn)
  const displayText = (m) => (!m.text ? '' : srcOf(m) === S.lang ? m.text : m.translations?.[S.lang]);
  const isMine = (m) => !!S.me && (m.uid ? m.uid === S.me.uid : m.from === S.me.id);
  const isMention = (m) => !!S.me && !isMine(m) && !m.deleted && ((m.mentions || []).includes(S.me.uid) || (m.mentions || []).includes('*')
    || (!m.mentions?.length && m.text && m.text.toLowerCase().includes('@' + S.me.name.toLowerCase())));
  function convName(uid) {
    const u = userByUid(uid); if (u) return u.name;
    for (const m of [...S.msgs.values()].reverse()) if (m.dm && convOf(m) === uid) return m.uid === uid ? m.name : m.toName;
    return "?";
  }

  function openConv(key) {
    if (document.body.classList.contains('annot-open') && !isMobile()) { document.body.classList.add('wb-chat'); localStorage.setItem('pm.wb-chat', '1'); dispatchEvent(new Event('resize')); }
    if (key !== 'group' && sideMode()) { S.dmOpen.add(key); if (S.conv !== 'group') openConv('group'); return openSide(key); }
    if (key !== 'group') S.dmOpen.add(key);
    S.conv = key; const had = S.unread.delete(key); S.unseenHere = 0;
    if (had && key !== 'group') renderPeople();
    setReply(null);
    renderConv();
    if (S.inCall) showChat(true);
    if (!noHover()) input.focus();
  }
  function renderConv() {
    const box = $('#messages');
    box.innerHTML = ''; S.lastMsg = null;
    for (const m of S.msgs.values()) if (convOf(m) === S.conv && (S.conv === 'group' || m.type !== 'system')) drawMsg(m);
    scrollMsgs();
    renderConvBar(); renderChatTitle(); renderComposerLock(); renderPins(); updateTabBadge();
    $('#btnCards').classList.toggle('hidden', S.conv !== 'group');
    $('#pinBar').classList.toggle('in-dm', S.conv !== 'group');
  }
  function renderChatTitle() {
    const title = S.room?.title || t('room.untitled');
    $('#chatTitle').replaceChildren(S.conv === 'group' ? title : h('span', { class: 'dm-title' }, h('span', { html: icon('chat') }), t('dm.with', { name: convName(S.conv) })));
  }
  const dmAllowed = (u) => (S.room?.settings?.allowPrivate !== false) || amMod() || isMod(u);
  // chọn người để nhắn riêng
  function openDmPicker(anchor) {
    const others = [...S.users.values()].filter((u) => u.id !== S.me?.id && u.uid !== S.me?.uid);
    const seen = new Set();
    const list = others.filter((u) => !seen.has(u.uid) && seen.add(u.uid));
    if (!list.length) return toast(t('dm.none'));
    const ok = list.filter(dmAllowed);
    if (!ok.length) return toast(t('chat.privateOff'));
    openMenu(ok.map((u) => [avatar(u, 'sm').outerHTML, `${u.name}${S.unread.get(u.uid) ? ` (${S.unread.get(u.uid)})` : ''}`, () => { closeDrawers(); openConv(u.uid); }]), anchor, t('dm.pick'));
  }
  function renderConvBar() {
    const keys = [...S.dmOpen];
    const bar = $('#convBar');
    bar.classList.remove('hidden');
    const canDm = (S.room?.settings?.allowPrivate !== false) || amMod() || [...S.users.values()].some(isMod);
    const others = [...S.users.values()].some((u) => u.uid !== S.me?.uid);
    const newBtn = canDm && others ? h('button', { class: 'conv new', title: t('dm.hint'), onclick: (e) => openDmPicker(e.currentTarget) }, h('span', { html: icon('chat') }), t('dm.newBtn')) : '';
    if (!keys.length) { bar.replaceChildren(h('button', { class: `conv${S.conv === 'group' ? ' on' : ''}`, onclick: () => openConv('group') }, h('span', {}, h('span', { html: icon('users') }), t('dm.group'))), newBtn); return; }
    const chip = (key, label, extra) => {
      const n = S.unread.get(key) || 0;
      return h('button', { class: `conv${S.conv === key ? ' on' : ''}`, onclick: () => openConv(key) }, label, n ? h('i', { class: 'badge' }, n) : '', extra || '');
    };
    bar.replaceChildren(
      chip('group', h('span', {}, h('span', { html: icon('users') }), t('dm.group'))),
      ...keys.map((k) => {
        const online = !!userByUid(k);
        return chip(k, h('span', { class: online ? 'on-dot' : 'off-dot' }, convName(k)),
          h('span', { class: 'x', title: t('dm.close'), html: icon('x'), onclick: (e) => { e.stopPropagation(); S.dmOpen.delete(k); if (S.conv === k) openConv('group'); else renderConvBar(); } }));
      }), newBtn);
  }
  function bumpUnread(m) {
    const key = convOf(m);
    if (sideShows(key)) return;
    if (key === S.conv && chatVisible()) return;
    if (key !== S.conv) { S.unread.set(key, (S.unread.get(key) || 0) + 1); renderConvBar(); if (key !== 'group') renderPeople(); }
    if (S.inCall && !chatVisible()) { S.callUnread++; $('#cChatBadge').textContent = S.callUnread; $('#cChatBadge').classList.remove('hidden'); }
  }
  function renderComposerLock() {
    if (!S.me) return;
    const s = S.room?.settings || {};
    let lock = null;
    if (S.conv === 'group' && s.allowChat === false && !amMod()) lock = 'chat.locked';
    if (S.conv !== 'group') {
      const peer = userByUid(S.conv);
      if (!peer) lock = 'chat.dmOffline';
      else if (s.allowPrivate === false && !amMod() && !isMod(peer)) lock = 'chat.privateOff';
    }
    $('#chatLocked').classList.toggle('hidden', !lock);
    if (lock) $('#chatLocked').textContent = t(lock);
    $('#chatForm').classList.toggle('disabled', !!lock);
    input.disabled = !!lock;
    renderSideLock();
  }

  // ---------- vẽ tin nhắn ----------
  function drawMsg(m, box = $('#messages'), st = S) {
    const prev = st.lastMsg;
    if (!prev || dayKey(prev.ts) !== dayKey(m.ts)) box.append(h('div', { class: 'day', 'data-ts': m.ts }, fmtDay(m.ts)));
    st.lastMsg = m;
    if (m.type === 'system') {
      const last = box.lastElementChild;
      const line = `${m.name} ${t(m.kind === 'join' ? 'sys.joined' : 'sys.left')} · ${fmtTime(m.ts)}`;
      if (last?.classList.contains('sys')) { last.dataset.n = Number(last.dataset.n || 1) + 1; last.textContent = `${line} · ${t('sys.more', { n: last.dataset.n - 1 })}`; }
      else box.append(h('div', { class: 'sys' }, line));
      return;
    }
    const mine = isMine(m);
    const cont = prev && prev.type !== 'system' && (prev.uid || prev.from) === (m.uid || m.from) && m.ts - prev.ts < 5 * 60e3 && !m.replyTo && !prev.deleted;
    const el = h('div', { class: `msg${mine ? ' mine' : ''}${cont ? ' cont' : ''}`, id: `m-${m.id}`, 'data-id': m.id },
      huMark(avatar(m), mine ? null : m.uid),
      h('div', { class: 'body' },
        h('div', { class: 'meta' }, h('b', { style: `color:${m.color}`, 'data-hu': mine ? null : m.uid }), h('span', {}, fmtTime(m.ts)), h('span', { class: 'lgslot' })),
        h('div', { class: 'bubble' }),
        h('div', { class: 'reacts' })),
      h('div', { class: 'msg-actions' }));
    // điện thoại: chạm vào tin nhắn để hiện thanh thao tác
    el.addEventListener('click', (e) => {
      if (!noHover() || e.target.closest('a,button,audio,video,.img-wrap,.msg-actions')) return;
      const on = !el.classList.contains('act');
      $$('.msg.act').forEach((x) => x.classList.remove('act'));
      el.classList.toggle('act', on);
    });
    box.append(el);
    refreshMsg(m); renderReacts(m); applySearch(el, m);
  }
  const msgOf = (el) => S.msgs.get(el.closest('.msg')?.dataset.id);
  function buildActions(el, m) {
    const box = $('.msg-actions', el);
    if (m.pending || m.deleted) { box.replaceChildren(); return; }
    const canDel = isMine(m) || (amMod() && !m.dm);
    const isImg = m.type === 'file' && !!window.PMAnn?.canOpen(m.file);
    box.replaceChildren(
      ...QUICK.map((e) => h('button', { onclick: (ev) => { ev.stopPropagation(); socket.emit('react', { id: msgOf(ev.currentTarget).id, emoji: e }); el.classList.remove('act'); } }, e)),
      h('button', { title: t('chat.reply'), html: icon('reply'), onclick: (ev) => { setReply(msgOf(ev.currentTarget)); el.classList.remove('act'); } }),
      isImg ? h('button', { class: 'wb', title: t('ann.openHint'), onclick: (ev) => { openAnnotator(msgOf(ev.currentTarget)); el.classList.remove('act'); } }, h('span', { html: icon('edit') }), h('em', {}, t('ann.open'))) : '',
      !m.dm ? h('button', { title: t('chat.pin'), html: icon('pin'), onclick: (ev) => { socket.emit('pin', { id: msgOf(ev.currentTarget).id }); el.classList.remove('act'); } }) : '',
      !m.dm && !isMine(m) && userByUid(m.uid) ? h('button', { title: t('menu.dm'), html: icon('chat'), onclick: () => openConv(m.uid) }) : '',
      canDel ? h('button', { class: 'bad', title: t('chat.delete'), html: icon('trash'), onclick: (ev) => { const x = msgOf(ev.currentTarget); if (confirm(t('confirm.delete'))) socket.emit('del-msg', { id: x.id }); } }) : '',
    );
  }
  function refreshMsg(m) {
    const el = byId(`m-${m.id}`); if (!el || m.type === 'system') return;
    $('.meta b', el).textContent = isMine(m) ? t('people.you') : m.name;
    el.classList.toggle('mention', isMention(m));
    el.classList.toggle('sending', !!m.pending);
    el.classList.toggle('failed', !!m.failed);
    el.classList.toggle('deleted', !!m.deleted);
    const b = $('.bubble', el); b.innerHTML = '';
    b.classList.toggle('media', m.type === 'file' && /^image\//.test(m.file?.mime || '') && !m.text && !m.deleted);
    buildActions(el, m);
    if (m.deleted) {
      b.append(h('span', { class: 'del' }, m.delBy ? t('chat.deletedBy', { by: m.delBy }) : t('chat.deleted')));
      $('.lgslot', el).replaceChildren();
      return;
    }
    if (m.replyTo) {
      const q = S.msgs.get(m.replyTo);
      if (q) b.append(h('div', { class: 'quote', onclick: () => jumpTo(q.id) }, `${q.name}: ${(displayText(q) || q.text || q.file?.name || '').slice(0, 80)}`));
    }
    if (m.type === 'file' && m.file) b.append(renderFile(m));
    if (m.pending && m.progress != null) b.append(h('div', { class: 'up-prog' }, h('i', { style: `width:${Math.round(m.progress * 100)}%` })));
    const isCard = !!(m.poll || m.quiz); b.classList.toggle('card', isCard);
    if (isCard) b.append(cards.render(m));
    else if (m.text) {
      const tx = displayText(m);
      const cap = h('div', { class: 'txt' });
      if (tx != null) {
        cap.append(rich(tx));
        if (srcOf(m) !== S.lang) cap.append(h('span', { class: `orig${m.draft?.[S.lang] ? ' draft' : ''}` }, m.text));
      } else {
        cap.append(rich(m.text), h('span', { class: 'orig pending' }, t('chat.translating')));
        if (!m.pending) requestTranslation(m);
      }
      b.append(cap);
    }
    if (m.failed) b.append(h('div', { class: 'fail' }, t('chat.sendFailed')));
    const slot = $('.lgslot', el);
    slot.replaceChildren(srcOf(m) !== S.lang && m.text ? h('span', { class: 'lg' }, `${srcOf(m)} → ${S.lang}`) : '');
    if (m.pending && !m.progress) slot.append(h('span', { class: 'sending-tag' }, '•••'));
    if (S.room?.pins.includes(m.id)) slot.append(h('span', { class: 'pinned-tag' }, h('span', { html: icon('pin') }), t('chat.pinned')));
  }
  // văn bản: tô sáng @tên và biến liên kết thành link bấm được
  function rich(text) {
    const frag = document.createDocumentFragment();
    const names = [...new Set([...S.users.values()].map((u) => u.name).concat(S.me ? [S.me.name] : []))].sort((a, b) => b.length - a.length).map(escRe);
    const re = new RegExp(`(https?:\\/\\/[^\\s<>"]+)|(@(?:all|${names.join('|') || '\\u0000'}))`, 'giu');
    let i = 0, mm;
    while ((mm = re.exec(text))) {
      if (mm.index > i) frag.append(text.slice(i, mm.index));
      if (mm[1]) frag.append(h('a', { href: mm[1], target: '_blank', rel: 'noopener noreferrer' }, mm[1]));
      else frag.append(h('span', { class: `mention-tag${S.me && (mm[2].toLowerCase() === '@' + S.me.name.toLowerCase() || mm[2].toLowerCase() === '@all') ? ' me' : ''}` }, mm[2]));
      i = mm.index + mm[0].length;
    }
    if (i < text.length) frag.append(text.slice(i));
    return frag;
  }
  function requestTranslation(m) {
    const key = `${m.id}|${S.lang}`;
    if (translating.has(key)) return;
    translating.add(key);
    setTimeout(() => {
      if (m.translations?.[S.lang]) return;
      const lang = S.lang;
      socket.emit('translate', { text: m.text, from: srcOf(m), to: lang }, (res) => {
        translating.delete(key);
        if (res?.text) { m.translations[lang] = res.text; if (lang === S.lang) { refreshMsg(m); renderPins(); } }
        else { const p = $(`#m-${CSS.escape(m.id)} .pending`); if (p) p.textContent = t('chat.translateFailed'); }
      });
    }, Date.now() - m.ts < 4000 ? 2500 : 0);
  }
  const fileIcon = (mime) => (/pdf/.test(mime) ? 'PDF' : /zip|rar|7z/.test(mime) ? 'ZIP' : /sheet|excel|csv/.test(mime) ? 'XLS' : /word|document/.test(mime) ? 'DOC' : /presentation|powerpoint/.test(mime) ? 'PPT' : /audio/.test(mime) ? 'MP3' : /video/.test(mime) ? 'MP4' : /image/.test(mime) ? 'IMG' : 'FILE');
  const openImg = (src) => { $('#lightbox img').src = src; $('#lightbox').classList.remove('hidden'); };
  $('#lightbox').onclick = () => $('#lightbox').classList.add('hidden');
  function renderFile(m) {
    const f = m.file, mime = f.mime || '';
    const src = m.localUrl || f.url;
    if (mime.startsWith('image/')) {
      const img = h('img', { src, alt: f.name, decoding: 'async', loading: 'lazy', draggable: 'false' });
      const wrap = h('div', { class: 'img-wrap', style: f.w && f.h ? `aspect-ratio:${f.w}/${f.h};width:min(100%, ${Math.min(f.w, 420)}px)` : '' }, img);
      img.onload = () => { if (!f.w) { f.w = img.naturalWidth; f.h = img.naturalHeight; drawAnnOverlay(m); } };
      if (!m.pending) {
        wrap.onclick = (e) => { if (!e.target.closest('.ann-btn')) openAnnotator(m); };
        wrap.append(h('button', { class: 'ann-btn', onclick: () => openAnnotator(m) }, h('span', { html: icon('edit') }), t('ann.open')));
      }
      setTimeout(() => drawAnnOverlay(m));
      return wrap;
    }
    if (f.voice || mime.startsWith('audio/')) return h('div', {}, h('audio', { src, controls: '', preload: 'metadata' }), f.voice ? null : h('small', {}, f.name));
    if (mime.startsWith('video/')) return h('video', { src, controls: '', preload: 'metadata', playsinline: '' });
    const card = h('a', { class: 'file-card', href: f.url || '#', download: f.name, target: '_blank', rel: 'noopener' },
      h('span', { class: 'ic' }, fileIcon(mime)), h('span', {}, f.name, h('small', {}, fmtSize(f.size))));
    if (!m.pending && window.PMDoc?.isOffice(f)) {
      const rv = f.rev;
      return h('div', { class: 'doc-card office' }, card,
        rv ? h('div', { class: 'rev-bar' }, h('span', { class: 'rev-chip' }, t('de.verChip', { v: rv.v }))) : '',
        h('button', { class: 'wb-btn', title: t('de.openHint'), onclick: (e) => { e.preventDefault(); openDoc(m); } }, h('span', { html: icon('edit') }), t('de.open')));
    }
    if (m.pending || !window.PMAnn?.isPdf(f)) return card;
    const n = (S.ann.get(m.id) || []).filter((x) => ['pin', 'area', 'fix'].includes(x.tool));
    const open = n.filter((x) => !x.resolved).length;
    const rev = f.rev;
    return h('div', { class: `doc-card${rev ? ' rev' : ''}` }, card,
      rev ? h('div', { class: 'rev-bar' }, h('span', { class: 'rev-chip' }, t('rev.chip', { v: rev.v, n: rev.applied ?? rev.n })),
        h('button', { class: 'btn sm', onclick: (e) => { e.preventDefault(); window.PMAnn.compare(annCtx, m, S.msgs.get(rev.prev) || S.msgs.get(rev.of)); } }, '⇆ ', t('rev.compare'))) : '',
      h('button', { class: 'wb-btn', title: t('ann.openHint'), onclick: (e) => { e.preventDefault(); openAnnotator(m); } }, h('span', { html: icon('edit') }), t('ann.open')),
      n.length ? h('span', { class: `doc-notes${open ? '' : ' done'}` }, open ? t('ann.openNotes', { n: open }) : t('ann.allDone', { n: n.length })) : '');
  }
  function renderReacts(m) {
    const box = $(`#m-${CSS.escape(m.id)} .reacts`); if (!box) return;
    box.replaceChildren(...Object.entries(m.reactions || {}).map(([e, who]) =>
      h('button', { class: who.includes(S.me?.name) ? 'me' : '', title: who.join(', '), onclick: () => socket.emit('react', { id: m.id, emoji: e }) }, `${e} ${who.length}`)));
  }
  socket.on('chat', (m) => {
    // tin của chính mình đã hiện sẵn (gửi lạc quan) -> chỉ thay bằng bản chính thức
    if (m.cid && S.pending.has(m.cid)) { const tmp = S.pending.get(m.cid); S.pending.delete(m.cid); replaceMsg(tmp, m); return; }
    S.msgs.set(m.id, m);
    if (m.dm) S.dmOpen.add(convOf(m));
    if (m.dm && sideShows(convOf(m))) {
      const el = $('#dmMessages'), near = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
      drawMsg(m, el, SD); if (near || isMine(m)) el.scrollTop = el.scrollHeight;
      if (!isMine(m)) renderSideTabs();
    } else if (m.type === 'system' || convOf(m) === S.conv) {
      const near = isNearBottom();
      drawMsg(m);
      if (near || isMine(m)) scrollMsgs();
    }
    if (m.type === 'file') renderFiles();
    if (m.type === 'system' || isMine(m)) return;
    bumpUnread(m);
    if (m.poll || m.quiz) cards.announce(m, !chatVisible() || S.conv !== 'group' || document.hidden);
    if (m.dm && !sideShows(convOf(m)) && (convOf(m) !== S.conv || !chatVisible())) toast(t('dm.new', { name: m.name }), { ms: 6000, actions: [[t('dm.view'), () => openConv(convOf(m)), 'accent']] });
    if (isMention(m)) { beep(1046); if (convOf(m) !== S.conv || !chatVisible() || document.hidden) toast(t('chat.mentioned', { name: m.name }), { ms: 6000, actions: [[t('dm.view'), () => { openConv(convOf(m)); setTimeout(() => jumpTo(m.id), 50); }, 'accent']] }); }
    if (document.hidden || convOf(m) !== S.conv || !chatVisible()) { if (convOf(m) === S.conv) S.unseenHere++; }
    updateTabBadge();
    if (!m.dm && S.minutes && isNotesOpen()) scheduleMinutes();
  });
  // ----- số tin chưa đọc trên tab trình duyệt (tiêu đề + biểu tượng) -----
  S.unseenHere = 0;
  const isNotesOpen = () => !$('#app').classList.contains('no-panel') && $('.pane.active')?.dataset.pane === 'notes';
  function unreadTotal() { let n = S.unseenHere; for (const v of S.unread.values()) n += v; return n; }
  let favBase = null, favLast = -1;
  function drawFavicon(n) {
    if (n === favLast) return; favLast = n;
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 64, 64); grd.addColorStop(0, '#ff9f0a'); grd.addColorStop(1, '#ff375f');
    g.fillStyle = grd; g.beginPath(); g.roundRect(4, 4, 56, 56, 16); g.fill();
    g.fillStyle = '#fff'; g.font = 'bold 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('P', 32, 35);
    if (n > 0) {
      const txt = n > 99 ? '99+' : String(n);
      g.fillStyle = '#e11d48'; g.strokeStyle = '#fff'; g.lineWidth = 4;
      const w = Math.max(34, 14 + txt.length * 15);
      g.beginPath(); g.roundRect(64 - w, 0, w, 34, 17); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.font = 'bold 24px system-ui, sans-serif'; g.fillText(txt, 64 - w / 2, 18);
    }
    $('#favicon').href = c.toDataURL('image/png');
  }
  function updateTabBadge() {
    if (!S.me) { if (S.meets?.length) { const p = meetPings(); document.title = p ? `(${p}) PolyMeet` : 'PolyMeet'; drawFavicon(p); } return; }
    if (!document.hidden && chatVisible()) S.unseenHere = 0;
    const n = unreadTotal() + meetPings();
    const waiting = amMod() ? S.lobby.length : 0;
    const base = `${S.room?.title || t('room.untitled')} · PolyMeet`;
    document.title = (waiting ? `🔔 ${t('lobby.titleWaiting', { n: waiting })} · ` : '') + (n ? `(${n}) ${base}` : base);
    drawFavicon(n + waiting);
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) updateTabBadge(); });
  addEventListener('focus', () => updateTabBadge());
  function replaceMsg(tmp, m) {
    const el = byId(`m-${tmp.id}`);
    if (tmp.localUrl) m.localUrl = tmp.localUrl;
    S.msgs.delete(tmp.id); S.msgs.set(m.id, m);
    if (S.lastMsg === tmp) S.lastMsg = m;
    if (SD.lastMsg === tmp) SD.lastMsg = m;
    if (el) { el.id = `m-${m.id}`; el.dataset.id = m.id; refreshMsg(m); renderReacts(m); }
    if (m.type === 'file') renderFiles();
  }
  socket.on('chat-src', ({ id, src }) => {
    const m = S.msgs.get(id); if (!m) return;
    m.src = src;
    const near = isNearBottom(); refreshMsg(m); if (near) scrollMsgs();
  });
  socket.on('chat-translation', ({ id, lang, text, error, draft }) => {
    const m = S.msgs.get(id); if (!m || error) return;
    m.translations[lang] = text;
    m.draft ||= {}; m.draft[lang] = !!draft;
    if (lang === S.lang) {
      const near = isNearBottom(); refreshMsg(m); if (near) scrollMsgs();
      if (S.room?.pins.includes(id)) renderPins();
    }
  });
  socket.on('reactions', ({ id, reactions }) => { const m = S.msgs.get(id); if (m) { m.reactions = reactions; renderReacts(m); } });
  socket.on('msg-deleted', ({ id, delBy }) => {
    const m = S.msgs.get(id); if (!m) return;
    Object.assign(m, { deleted: true, delBy, text: '', file: null, poll: null, quiz: null, translations: {}, reactions: {} });
    S.ann.delete(id);
    refreshMsg(m); renderReacts(m); renderFiles(); renderPins();
    if (window.PMAnn?.current() === id) window.PMAnn.close();
  });
  const isNearBottom = () => { const el = $('#messages'); return el.scrollHeight - el.scrollTop - el.clientHeight < 160; };
  const scrollMsgs = () => { const el = $('#messages'); el.scrollTop = el.scrollHeight; };
  function jumpTo(id) {
    const m = S.msgs.get(id); if (!m) return;
    if (convOf(m) !== S.conv) openConv(convOf(m));
    const el = byId(`m-${id}`); if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
    if (innerWidth <= 1200) $('#app').classList.add('no-panel');
  }
  const searchQ = () => fold($('#search').value.trim());
  function applySearch(el, m) {
    const q = searchQ();
    if (!q) { el.style.display = ''; el.classList.remove('hit'); return; }
    const ok = fold([m.text, displayText(m), m.file?.name, m.name].join(' ')).includes(q);
    el.style.display = ok ? '' : 'none'; el.classList.toggle('hit', ok);
  }
  $('#search').addEventListener('input', () => {
    const q = searchQ();
    $$('#messages .day, #messages .sys').forEach((d) => (d.style.display = q ? 'none' : ''));
    for (const m of S.msgs.values()) { const el = byId(`m-${m.id}`); if (el) applySearch(el, m); }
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
    const list = (S.room?.pins || []).map((id) => S.msgs.get(id)).filter((m) => m && !m.deleted).reverse();
    const label = (m) => displayText(m) || m.text || (m.file ? m.file.name : '');
    $('#pinBar').classList.toggle('hidden', !list.length || S.conv !== 'group');
    if (list.length) $('#pinText').textContent = `${list[0].name}: ${label(list[0])}`;
    $('#pinBar').onclick = (e) => { if (e.target.closest('#pinAll')) return; jumpTo(list[0]?.id); };
    $('#pinList').replaceChildren(...(list.length ? list.map((m) => h('div', { class: 'list-item', onclick: () => jumpTo(m.id) },
      h('div', { class: 'who' }, h('b', {}, m.name), h('span', {}, `${fmtDay(m.ts)} ${fmtTime(m.ts)}`)), label(m)))
      : [h('div', { class: 'empty-mini' }, t('pins.empty'))]));
  }
  $('#pinAll').onclick = () => openPanel('pins');

  function renderFiles() {
    const files = [...S.msgs.values()].filter((m) => m.type === 'file' && m.file && !m.deleted && !m.pending).reverse();
    const imgs = files.filter((m) => /^image\//.test(m.file.mime));
    const others = files.filter((m) => !/^image\//.test(m.file.mime));
    $('#gallery').replaceChildren(...imgs.map((m) => h('button', { class: 'g-item', onclick: () => openAnnotator(m) },
      h('img', { src: m.localUrl || m.file.url, alt: m.file.name, loading: 'lazy', decoding: 'async' }),
      S.ann.get(m.id)?.length ? h('i', { class: 'badge' }, String(S.ann.get(m.id).length)) : '',
      m.dm ? h('i', { class: 'badge dm' }, '🔒') : '')));
    $('#fileList').replaceChildren(...(others.length ? others.map((m) => {
      const a = h('a', { class: 'list-item file-card', href: m.file.url, download: m.file.name, target: '_blank', rel: 'noopener' },
        h('span', { class: 'ic' }, m.file.voice ? 'MP3' : fileIcon(m.file.mime)),
        h('span', {}, m.file.voice ? t('files.voice') : m.file.name, h('small', {}, `${m.name} · ${fmtSize(m.file.size)} · ${fmtTime(m.ts)}`)));
      if (window.PMDoc?.isOffice(m.file)) return h('div', { class: 'doc-row' }, a, h('button', { class: 'btn sm', title: t('de.openHint'), onclick: () => openDoc(m) }, h('span', { html: icon('edit') }), t('de.open')));
      if (!window.PMAnn?.isPdf(m.file)) return a;
      const n = (S.ann.get(m.id) || []).length;
      return h('div', { class: 'doc-row' }, a, h('button', { class: 'btn sm', title: t('ann.openHint'), onclick: () => openAnnotator(m) }, h('span', { html: icon('edit') }), n ? `${t('ann.open')} · ${n}` : t('ann.open')));
    })
      : imgs.length ? [] : [h('div', { class: 'empty-mini' }, t('files.empty'))]));
  }

  // ================= Cột nhắn riêng khi đang họp =================
  const SD = { lastMsg: null };
  S.side = null; S.sendTo = null;
  const sideMode = () => S.inCall && !isMobile() && !document.body.classList.contains('annot-open');
  const sideShows = (key) => !!S.side && S.side === key && sideMode();
  const sendTarget = () => S.sendTo || S.conv;
  const dmInput = $('#dmInput');
  function openSide(key) {
    S.side = key; S.unread.delete(key); SD.lastMsg = null;
    const app = $('#app'); app.classList.add('dm-on'); $('#dmCol').classList.remove('hidden');
    const box = $('#dmMessages'); box.innerHTML = '';
    for (const m of S.msgs.values()) if (m.dm && convOf(m) === key) drawMsg(m, box, SD);
    box.scrollTop = box.scrollHeight;
    renderSideTabs(); renderSideLock(); renderConvBar(); renderPeople(); updateTabBadge();
    dmInput.placeholder = t('dm.with', { name: convName(key) });
    if (!noHover()) dmInput.focus();
  }
  function closeSide() {
    if (!S.side) return;
    S.side = null; SD.lastMsg = null;
    $('#app').classList.remove('dm-on'); $('#dmCol').classList.add('hidden'); $('#dmMessages').innerHTML = '';
    renderConvBar();
  }
  function renderSideTabs() {
    if (!S.side) return;
    $('#dmTabs').replaceChildren(...[...S.dmOpen].map((k) => {
      const n = S.unread.get(k) || 0, online = !!userByUid(k);
      return h('button', { class: `conv${k === S.side ? ' on' : ''}`, onclick: () => openSide(k) },
        h('span', { class: online ? 'on-dot' : 'off-dot' }, convName(k)), n ? h('i', { class: 'badge' }, n) : '',
        h('span', { class: 'x', title: t('dm.close'), html: icon('x'), onclick: (e) => {
          e.stopPropagation(); S.dmOpen.delete(k);
          if (k !== S.side) return renderSideTabs();
          const next = [...S.dmOpen][0]; next ? openSide(next) : closeSide();
        } }));
    }), h('button', { class: 'conv new', title: t('dm.hint'), onclick: (e) => openDmPicker(e.currentTarget) }, h('span', { html: icon('chat') })));
  }
  function renderSideLock() {
    if (!S.side) return;
    const peer = userByUid(S.side), s = S.room?.settings || {};
    const lock = !peer ? 'chat.dmOffline' : s.allowPrivate === false && !amMod() && !isMod(peer) ? 'chat.privateOff' : null;
    $('#dmLocked').classList.toggle('hidden', !lock); if (lock) $('#dmLocked').textContent = t(lock);
    $('#dmForm').classList.toggle('disabled', !!lock); dmInput.disabled = !!lock;
  }
  const sideSend = (fn) => { S.sendTo = S.side; try { fn(); } finally { S.sendTo = null; } };
  let dmTypingT, dmTypingOn = false;
  dmInput.addEventListener('input', () => {
    dmInput.style.height = 'auto'; dmInput.style.height = Math.min(dmInput.scrollHeight, 120) + 'px';
    if (!dmTypingOn) { dmTypingOn = true; socket.emit('typing', { on: true, to: S.side }); }
    clearTimeout(dmTypingT); dmTypingT = setTimeout(() => { dmTypingOn = false; socket.emit('typing', { on: false, to: S.side }); }, 1500);
  });
  dmInput.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); $('#dmForm').requestSubmit(); } });
  $('#dmForm').onsubmit = (e) => {
    e.preventDefault();
    const text = dmInput.value.trim(); if (!text || dmInput.disabled || !S.side) return;
    const keepReply = S.replyTo; S.replyTo = null;
    sideSend(() => sendText(text, []));
    S.replyTo = keepReply;
    dmInput.value = ''; dmInput.style.height = '';
    dmTypingOn = false; socket.emit('typing', { on: false, to: S.side });
  };
  $('#dmAttach').onclick = () => $('#dmFile').click();
  $('#dmFile').onchange = (e) => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) { const to = S.side; S.sendTo = to; sendFile({ file: f, url: /^image\//.test(f.type) ? URL.createObjectURL(f) : null }, '', []); S.sendTo = null; }
  };
  $('#dmClose').onclick = closeSide;
  // kéo mép trái để chỉnh độ rộng khung chat chung / cột nhắn riêng (ghi nhớ cho lần sau)
  function makeGrip(grip, prop, min, max) {
    const saved = Number(localStorage.getItem(`pm.${prop}`));
    const R = document.documentElement; // đặt ở gốc để cả bảng trắng (ngoài #app) cũng đọc được độ rộng
    if (saved) R.style.setProperty(`--${prop}`, `${saved}px`);
    grip.addEventListener('pointerdown', (e) => {
      e.preventDefault(); grip.setPointerCapture(e.pointerId);
      const col = grip.parentElement, startX = e.clientX, startW = col.getBoundingClientRect().width;
      document.body.classList.add('resizing');
      const move = (ev) => {
        const w = Math.round(Math.min(max(), Math.max(min, startW + (startX - ev.clientX))));
        R.style.setProperty(`--${prop}`, `${w}px`); localStorage.setItem(`pm.${prop}`, w);
        if (document.body.classList.contains('annot-open')) dispatchEvent(new Event('resize'));
      };
      const up = () => { document.body.classList.remove('resizing'); grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); };
      grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up);
    });
    grip.addEventListener('dblclick', () => { R.style.removeProperty(`--${prop}`); localStorage.removeItem(`pm.${prop}`); dispatchEvent(new Event('resize')); });
  }
  // luôn chừa tối thiểu ~420px cho khung video
  const colW = (sel) => { const el = $(sel); return el && el.offsetParent ? el.getBoundingClientRect().width : 0; };
  makeGrip($('#chatGrip'), 'chat-w', 260, () => Math.max(260, innerWidth - 470 - colW('#dmCol')));
  makeGrip($('#dmGrip'), 'side-w', 240, () => Math.max(240, innerWidth - 470 - colW('#app > .chat')));


  // ================= composer: gửi lạc quan, caption cho file, @tag =================
  const input = $('#chatInput');
  let typingTimer, typingOn = false;
  const typingTo = () => (S.conv === 'group' ? null : S.conv);
  const autoGrow = () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 140) + 'px'; };
  input.addEventListener('input', () => {
    autoGrow();
    if (!typingOn) { typingOn = true; socket.emit('typing', { on: true, to: typingTo() }); }
    clearTimeout(typingTimer); typingTimer = setTimeout(() => { typingOn = false; socket.emit('typing', { on: false, to: typingTo() }); }, 1500);
    updateMentionPop();
  });
  input.addEventListener('keydown', (e) => {
    if (mentionState && handleMentionKey(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !(noHover() && isMobile())) { e.preventDefault(); $('#chatForm').requestSubmit(); }
  });
  input.addEventListener('blur', () => setTimeout(hideMentionPop, 150));
  $('#chatForm').onsubmit = (e) => {
    e.preventDefault(); setDictate(false);
    if (input.disabled) return;
    const text = input.value.trim();
    if (!text && !S.staged.length) return;
    const mentions = collectMentions(text);
    const staged = S.staged.splice(0);
    renderTray();
    if (staged.length) staged.forEach((item, i) => sendFile(item, i === 0 ? text : '', i === 0 ? mentions : []));
    else sendText(text, mentions);
    input.value = ''; autoGrow(); setReply(null); hideMentionPop();
    typingOn = false; socket.emit('typing', { on: false, to: typingTo() });
    if (!noHover()) input.focus();
  };
  function baseMsg(extra) {
    const cid = rid();
    const m = {
      id: `tmp-${cid}`, cid, pending: true, ts: Date.now(), from: S.me.id, uid: S.me.uid, name: S.me.name, color: S.me.color, lang: S.me.lang,
      replyTo: S.replyTo, translations: {}, reactions: {}, mentions: [], ...extra,
    };
    const to = sendTarget();
    if (to !== 'group') m.dm = [S.me.uid, to];
    S.pending.set(cid, m); S.msgs.set(m.id, m);
    if (to !== 'group' && sideShows(to)) { const el = $('#dmMessages'); drawMsg(m, el, SD); el.scrollTop = el.scrollHeight; }
    else { drawMsg(m); scrollMsgs(); }
    return m;
  }
  function failMsg(m, err) {
    m.failed = true; m.pending = false; S.pending.delete(m.cid); refreshMsg(m);
    toast(t(`err.${err}`) !== `err.${err}` ? t(`err.${err}`) : t('chat.sendFailed'));
    setTimeout(() => { byId(`m-${m.id}`)?.remove(); S.msgs.delete(m.id); }, 6000);
  }
  function sendText(text, mentions) {
    const to = sendTarget();
    const m = baseMsg({ type: 'text', text, mentions });
    m.to = to === 'group' ? null : to;
    pushText(m);
  }
  // mất kết nối thì tin nằm chờ, vào lại phòng sẽ tự gửi bù
  function pushText(m) {
    if (!socket.connected || !S.joined) return;
    const via = socket.id;
    socket.timeout(15000).emit('chat', { type: 'text', text: m.text, replyTo: m.replyTo, cid: m.cid, mentions: m.mentions, to: m.to }, (err, res) => {
      if (!S.pending.has(m.cid)) return;
      if (err) { if (socket.connected && socket.id === via && S.joined) failMsg(m, 'timeout'); return; }
      if (res?.error) failMsg(m, res.error);
    });
  }
  // nén ảnh lớn trước khi gửi: gửi nhanh hơn nhiều, người nhận tải về cũng nhanh
  async function prepareImage(file) {
    if (!/^image\/(jpeg|png|webp|bmp|gif|avif|heic|heif)$/i.test(file.type)) return { file };
    try {
      const bmp = await createImageBitmap(file);
      const w = bmp.width, hh = bmp.height;
      if (/gif/i.test(file.type) || (file.size < 1.2e6 && Math.max(w, hh) <= 2560)) { bmp.close?.(); return { file, w, h: hh }; }
      const s = Math.min(1, 2048 / Math.max(w, hh));
      const cw = Math.round(w * s), ch = Math.round(hh * s);
      const c = document.createElement('canvas'); c.width = cw; c.height = ch;
      c.getContext('2d').drawImage(bmp, 0, 0, cw, ch); bmp.close?.();
      const type = /png/i.test(file.type) ? 'image/webp' : 'image/jpeg';
      const blob = await new Promise((r) => c.toBlob(r, type, 0.86));
      if (!blob || blob.size >= file.size) return { file, w, h: hh };
      return { file: new File([blob], file.name.replace(/\.\w+$/, '') + (type === 'image/webp' ? '.webp' : '.jpg'), { type }), w: cw, h: ch };
    } catch { return { file }; }
  }
  async function sendFile(item, caption, mentions, extra = {}) {
    const raw = item.file;
    if (raw.size > S.cfg.maxFileMb * 1048576) return toast(t('toast.tooBig', { name: raw.name, mb: S.cfg.maxFileMb }));
    const isImg = /^image\//.test(raw.type);
    const to = sendTarget();
    const m = baseMsg({ type: 'file', text: caption, mentions, progress: 0, localUrl: item.url || (isImg || /^(audio|video)\//.test(raw.type) ? URL.createObjectURL(raw) : null),
      file: { name: raw.name, size: raw.size, mime: raw.type, voice: !!extra.voice, w: item.w, h: item.h } });
    const { file, w, h: hh } = isImg ? await prepareImage(raw) : { file: raw };
    if (w) { m.file.w = w; m.file.h = hh; }
    m.file.size = file.size;
    const fd = new FormData(); fd.append('file', file, file.name);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.setRequestHeader('x-session', S.session);
    xhr.upload.onprogress = (e) => {
      if (!e.lengthComputable) return;
      m.progress = e.loaded / e.total;
      const bar = $(`#m-${CSS.escape(m.id)} .up-prog i`); if (bar) bar.style.width = `${Math.round(m.progress * 100)}%`;
    };
    xhr.onload = () => {
      let res = {}; try { res = JSON.parse(xhr.responseText); } catch { /* */ }
      if (xhr.status !== 200) return failMsg(m, 'upload');
      m.progress = null;
      socket.timeout(15000).emit('chat', { type: 'file', file: { ...res, w: m.file.w, h: m.file.h, voice: !!extra.voice }, text: caption, mentions, replyTo: m.replyTo, cid: m.cid, to: to === 'group' ? null : to },
        (err, r) => { if (err) failMsg(m, 'timeout'); else if (r?.error) failMsg(m, r.error); });
    };
    xhr.onerror = () => failMsg(m, 'upload');
    xhr.send(fd);
  }
  // khay đính kèm: chọn file -> xem trước -> gõ chú thích -> gửi
  function stageFiles(files) {
    for (const f of files) {
      if (f.size > S.cfg.maxFileMb * 1048576) { toast(t('toast.tooBig', { name: f.name, mb: S.cfg.maxFileMb })); continue; }
      S.staged.push({ file: f, url: /^image\//.test(f.type) ? URL.createObjectURL(f) : null });
    }
    renderTray();
    if (!noHover()) input.focus();
  }
  function renderTray() {
    $('#tray').classList.toggle('hidden', !S.staged.length);
    $('#tray').replaceChildren(...S.staged.map((it, i) => h('div', { class: 'tray-item' },
      it.url ? h('img', { src: it.url, alt: '' }) : h('span', { class: 'ic' }, fileIcon(it.file.type)),
      h('small', {}, it.file.name),
      h('button', { class: 'rm', html: icon('x'), title: t('common.cancel'), onclick: () => { S.staged.splice(i, 1); renderTray(); } }))),
      S.staged.length ? h('div', { class: 'tray-hint' }, t('chat.captionHint')) : '');
    input.placeholder = t(S.staged.length ? 'chat.captionPh' : 'chat.placeholder');
  }
  function setReply(m) {
    S.replyTo = m?.id || null;
    $('#replyBar').classList.toggle('hidden', !m);
    if (m) { $('#replyBar span').textContent = `↩ ${m.name}: ${(displayText(m) || m.text || m.file?.name || '').slice(0, 70)}`; input.focus(); }
  }
  $('#cancelReply').onclick = () => setReply(null);
  const typers = new Map();
  socket.on('typing', ({ id, name, on, dm, uid }) => {
    const key = `${dm ? uid : 'group'}|${id}`;
    on ? typers.set(key, name) : typers.delete(key);
    const n = [...typers].filter(([k]) => k.startsWith(`${S.conv}|`)).map(([, v]) => v);
    $('#typing').textContent = n.length ? t('chat.typing', { names: n.slice(0, 2).join(', ') }) : '';
    const sn = S.side ? [...typers].filter(([k]) => k.startsWith(`${S.side}|`)).map(([, v]) => v) : [];
    $('#dmTyping').textContent = sn.length ? t('chat.typing', { names: sn.join(', ') }) : '';
  });

  // @tag tên
  let mentionState = null;
  function mentionCands(q) {
    const f = fold(q);
    const list = [...S.users.values()].filter((u) => u.uid !== S.me.uid && fold(u.name).includes(f)).map((u) => ({ uid: u.uid, name: u.name, color: u.color, lang: u.lang }));
    if (S.conv === 'group' && fold('all mọi người everyone ' + t('mention.all')).includes(f)) list.unshift({ uid: '*', name: 'all', label: t('mention.all'), color: '#ff9f0a' });
    return list.slice(0, 8);
  }
  function updateMentionPop() {
    const v = input.value.slice(0, input.selectionStart);
    const mm = v.match(/(?:^|\s)@([^\s@]{0,30})$/u);
    if (!mm) return hideMentionPop();
    const cands = mentionCands(mm[1]);
    if (!cands.length) return hideMentionPop();
    mentionState = { start: v.length - mm[1].length - 1, end: v.length, cands, sel: Math.min(mentionState?.sel || 0, cands.length - 1) };
    drawMentionPop();
  }
  function drawMentionPop() {
    const p = $('#mentionPop');
    p.classList.remove('hidden');
    p.replaceChildren(h('div', { class: 'mp-title' }, t('chat.mention')), ...mentionState.cands.map((c, i) => h('button', {
      type: 'button', class: i === mentionState.sel ? 'sel' : '', onmousedown: (e) => { e.preventDefault(); pickMention(c); },
    }, avatar({ name: c.label || c.name, color: c.color }, 'sm'), h('span', {}, c.label ? `@all · ${c.label}` : c.name), c.lang ? h('small', {}, NATIVE[c.lang]) : '')));
  }
  function hideMentionPop() { mentionState = null; $('#mentionPop').classList.add('hidden'); }
  function handleMentionKey(e) {
    const st = mentionState;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); st.sel = (st.sel + (e.key === 'ArrowDown' ? 1 : -1) + st.cands.length) % st.cands.length; drawMentionPop(); return true; }
    if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(st.cands[st.sel]); return true; }
    if (e.key === 'Escape') { hideMentionPop(); return true; }
    return false;
  }
  function pickMention(c) {
    const st = mentionState; if (!st) return;
    const ins = `@${c.name} `;
    input.value = input.value.slice(0, st.start) + ins + input.value.slice(st.end);
    const pos = st.start + ins.length;
    input.setSelectionRange(pos, pos); hideMentionPop(); autoGrow(); input.focus();
  }
  function insertMention(u) {
    if (S.conv !== 'group') openConv('group');
    const pre = input.value && !/\s$/.test(input.value) ? ' ' : '';
    input.value += `${pre}@${u.name} `; autoGrow(); input.focus();
  }
  $('#btnMention').onclick = () => {
    const pos = input.selectionStart ?? input.value.length;
    const pre = pos > 0 && !/\s/.test(input.value[pos - 1]) ? ' ' : '';
    input.value = input.value.slice(0, pos) + pre + '@' + input.value.slice(pos);
    input.focus(); input.setSelectionRange(pos + pre.length + 1, pos + pre.length + 1); updateMentionPop();
  };
  function collectMentions(text) {
    const low = text.toLowerCase();
    const out = new Set();
    if (/(^|\s)@all\b/i.test(text)) out.add('*');
    for (const u of S.users.values()) if (u.uid !== S.me.uid && low.includes('@' + u.name.toLowerCase())) out.add(u.uid);
    return [...out];
  }

  // đính kèm
  const cards = window.PMCards({
    S, h, t, icon, socket, toast, avatar, openSheet, closeSheet, amMod, isMine, displayText, requestTranslation,
    repaint: (m) => { const near = isNearBottom(); refreshMsg(m); if (near) scrollMsgs(); },
    openChatAt: (m) => { if (!chatVisible()) showChat(true); if (S.conv !== 'group') openConv('group'); closeDrawers(); setTimeout(() => byId(`m-${m.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60); },
  });
  const cardItems = () => [[icon('poll'), t('pl.new'), () => cards.newPoll()], ...(amMod() ? [[icon('quiz'), t('qz.new'), () => cards.newQuiz()]] : [])];
  const openCards = (e) => { const l = cardItems(); if (l.length > 1) openMenu(l, e.currentTarget); else l[0][2](); };
  $('#btnCards').onclick = openCards; $('#cCards').onclick = openCards;
  // điện thoại: ô soạn tin hẹp nên gộp vào nút đính kèm
  $('#btnAttach').onclick = (e) => (isMobile() && S.conv === 'group' ? openMenu([[icon('attach'), t('chat.attach'), () => $('#fileInput').click()], ...cardItems()], e.currentTarget) : $('#fileInput').click());
  $('#fileInput').onchange = (e) => { stageFiles([...e.target.files]); e.target.value = ''; };
  input.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); stageFiles(f); } });
  const chatEl = $('.chat');
  let dragDepth = 0;
  chatEl.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types.includes('Files')) { dragDepth++; $('#dropZone').classList.remove('hidden'); } });
  chatEl.addEventListener('dragleave', () => { if (--dragDepth <= 0) { dragDepth = 0; $('#dropZone').classList.add('hidden'); } });
  chatEl.addEventListener('dragover', (e) => e.preventDefault());
  chatEl.addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; $('#dropZone').classList.add('hidden'); stageFiles([...(e.dataTransfer?.files || [])]); });
  let recorder = null, chunks = [], recStart = 0;
  // ----- nói thay gõ: lời nói hiện thành chữ trong ô nhập, sửa được trước khi gửi -----
  /** Nghe và trả chữ về liên tục; trả về hàm dừng */
  function listen(onText, onEnd) {
    let done = '', live = true, r = null;
    const inCallStt = !!rec; if (inCallStt) stopStt(); // trình duyệt chỉ nghe được một luồng
    const start = () => {
      r = new SR(); r.lang = BCP47[S.lang] || S.lang; r.continuous = true; r.interimResults = true;
      r.onresult = (e) => { let tmp = ''; for (let i = e.resultIndex; i < e.results.length; i++) { const x = e.results[i][0].transcript; if (e.results[i].isFinal) done = `${done} ${x.trim()}`.trim(); else tmp += x; } onText(`${done} ${tmp.trim()}`.trim()); };
      r.onerror = (e) => { if (/not-allowed|service-not-allowed|audio-capture/.test(e.error)) { live = false; onEnd?.('denied'); } };
      r.onend = () => { if (live) setTimeout(() => live && start(), 120); };
      try { r.start(); } catch { live = false; onEnd?.('fail'); }
    };
    start();
    return () => { live = false; try { r?.stop(); } catch { /* */ } if (inCallStt) setTimeout(startStt, 400); };
  }
  let stopDictate = null;
  function setDictate(on) {
    if (!on) { if (!stopDictate) return; stopDictate(); stopDictate = null; $('#btnDictate').classList.remove('rec'); $('#btnDictate').setAttribute('aria-pressed', 'false'); return; }
    const base = input.value.trimEnd();
    $('#btnDictate').classList.add('rec'); $('#btnDictate').setAttribute('aria-pressed', 'true'); toast(t('chat.dictating'));
    stopDictate = listen((x) => { if (!stopDictate) return; input.value = base ? `${base} ${x}` : x; autoGrow(); }, (why) => { setDictate(false); toast(t(why === 'denied' ? 'err.sttDenied' : 'err.noStt')); });
  }
  $('#btnDictate').classList.toggle('hidden', !SR);
  $('#btnDictate').onclick = () => setDictate(!stopDictate);
  $('#btnVoiceMsg').onclick = async () => {
    if (recorder) { recorder.stop(); return; }
    if (!window.MediaRecorder) return toast(t('err.noRecord'));
    let track;
    try { track = S.micTrack ? S.micTrack.clone() : (await navigator.mediaDevices.getUserMedia({ audio: true })).getAudioTracks()[0]; }
    catch { return toast(t('err.noMic')); }
    track.enabled = true; chunks = []; recStart = Date.now();
    // máy tính: vừa ghi âm vừa chuyển thành chữ, nhờ đó tin thoại cũng được dịch cho người nhận
    setDictate(false); let said = ''; const stopSaid = SR && !noHover() ? listen((x) => { said = x; }) : null;
    recorder = new MediaRecorder(new MediaStream([track]));
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      track.stop();
      $('#btnVoiceMsg').classList.remove('rec'); setIcon($('#btnVoiceMsg'), 'wave');
      const dur = (Date.now() - recStart) / 1000, type = recorder.mimeType || 'audio/webm';
      recorder = null; stopSaid?.();
      if (dur < 0.8) return toast(t('toast.tooShort'));
      if (stopSaid) await new Promise((r) => setTimeout(r, 700)); // chờ mấy chữ cuối
      const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
      sendFile({ file: new File(chunks, `voice-${Date.now()}.${ext}`, { type }) }, said, [], { voice: true });
    };
    recorder.start();
    $('#btnVoiceMsg').classList.add('rec'); setIcon($('#btnVoiceMsg'), 'stop');
    toast(t('toast.recording'));
  };

  // ================= chú thích ảnh realtime =================
  const annText = (s) => (!s.text ? '' : s.lang === S.lang ? s.text : s.translations?.[S.lang] || s.text);
  function drawAnnOverlay(m) {
    const el = byId(`m-${m.id}`); const wrap = el && $('.img-wrap', el);
    if (!wrap || !window.PMAnn) return;
    $('.ann-ov', wrap)?.remove(); $('.ann-count', wrap)?.remove();
    const shapes = S.ann.get(m.id) || [];
    if (!shapes.length || !m.file?.w) return;
    const svg = window.PMAnn.svg(shapes, m.file.w, m.file.h, annText); svg.classList.add('ann-ov');
    wrap.append(svg, h('span', { class: 'ann-count' }, h('span', { html: icon('edit') }), String(shapes.length)));
  }
  const annCtx = {
    socket, t, h, icon, toast, avatar, annText,
    get S() { return S; }, isMod: amMod,
    canEdit: (m) => S.room?.settings?.allowAnnotate !== false || amMod() || isMine(m),
    canClear: (m) => amMod() || isMine(m),
    shapes: (id) => S.ann.get(id) || [],
    sendImage: (file, caption) => {
      if (S.conv !== 'group' && !userByUid(S.conv)) openConv('group');
      sendFile({ file, url: URL.createObjectURL(file) }, caption, []);
    },
    insertText: (text) => {
      const m = S.annMsg, key = m ? convOf(m) : 'group';
      if (S.conv !== key) openConv(key === 'group' || userByUid(key) ? key : 'group');
      if (S.inCall) showChat(true);
      input.value = input.value ? `${input.value}\n${text}` : text;
      autoGrow(); input.focus();
    },
  };
  function openAnnotator(m) {
    if (!m || m.pending || m.deleted) return;
    if (!window.PMAnn) return openImg(m.file.url);
    S.annMsg = m;
    window.PMDoc?.close();
    window.PMAnn.open(annCtx, m);
  }
  // sửa chung Word / Excel: sửa đổi làm lúc mất mạng được giữ lại, vào lại phòng thì gửi bù
  const docCtx = Object.create(annCtx, { socket: { value: {
    emit: (ev, ...a) => { if (/^doc-(cells|blocks|sheet)$/.test(ev) && !(socket.connected && S.joined)) return void docQueue.push([ev, ...a]); socket.emit(ev, ...a); },
    timeout: (n) => socket.timeout(n),
  } } });
  function openDoc(m) {
    if (!m || m.pending || m.deleted || !window.PMDoc) return;
    window.PMAnn?.close?.();
    closeDrawers();
    docQueue.length = 0;
    window.PMDoc.open(docCtx, m);
  }
  socket.on('file-open', ({ msgId, name, file }) => {
    const m = S.msgs.get(msgId); if (!S.inCall || !m || window.PMAnn?.current() === msgId || window.PMDoc?.current()?.m.id === msgId) return;
    toast(t('call.fileOpen', { name, file }), { ms: 12000, actions: [[t('ann.follow'), () => (window.PMDoc?.isOffice(m.file) ? openDoc(m) : openAnnotator(m)), 'accent']] });
  });
  socket.on('doc-viewers', (p) => window.PMDoc?.event('viewers', p.msgId, p));
  socket.on('doc-cells', (p) => window.PMDoc?.event('cells', p.msgId, p));
  socket.on('doc-sheet', (p) => window.PMDoc?.event('sheet', p.msgId, p));
  socket.on('doc-blocks', (p) => window.PMDoc?.event('blocks', p.msgId, p));
  socket.on('doc-sel', (p) => window.PMDoc?.event('sel', p.msgId, p));
  const NOTE_TOOLS = ['pin', 'area', 'fix'];
  function refreshDocCard(msgId) { const m = S.msgs.get(msgId); if (m && window.PMAnn?.isPdf(m.file) && byId(`m-${m.id}`)) refreshMsg(m); }
  socket.on('ann-updated', ({ msgId, shape }) => {
    const l = S.ann.get(msgId) || [];
    const i = l.findIndex((x) => x.id === shape.id);
    const old = i >= 0 ? l[i] : null;
    if (i >= 0) l[i] = shape; else l.push(shape);
    S.ann.set(msgId, l);
    window.PMAnn?.event('updated', msgId, shape); refreshDocCard(msgId); renderFiles();
    const nr = shape.replies?.at(-1);
    if (old && nr && (old.replies || []).length < shape.replies.length && nr.uid !== S.me?.uid && (shape.uid === S.me?.uid || (old.replies || []).some((r) => r.uid === S.me?.uid)) && window.PMAnn?.current() !== msgId) {
      const m = S.msgs.get(msgId);
      toast(t('ann.newReply', { name: nr.name, n: shape.n }), { ms: 6000, actions: m ? [[t('dm.view'), () => openAnnotator(m), 'accent']] : [] });
    }
  });
  socket.on('ann-added', ({ msgId, shape }) => {
    const l = S.ann.get(msgId) || []; if (!l.some((x) => x.id === shape.id)) l.push(shape); S.ann.set(msgId, l);
    const m = S.msgs.get(msgId); if (m) drawAnnOverlay(m);
    window.PMAnn?.event('added', msgId, shape);
    refreshDocCard(msgId);
    if (m && shape.uid !== S.me?.uid && (NOTE_TOOLS.includes(shape.tool) || shape.tool === 'text') && window.PMAnn?.current() !== msgId) {
      toast(t('ann.newNote', { name: shape.name }), { ms: 5000, actions: [[t('dm.view'), () => openAnnotator(m), 'accent']] });
    }
    renderFiles();
  });
  socket.on('ann-deleted', ({ msgId, id }) => {
    const l = (S.ann.get(msgId) || []).filter((x) => x.id !== id); S.ann.set(msgId, l);
    const m = S.msgs.get(msgId); if (m) drawAnnOverlay(m);
    window.PMAnn?.event('deleted', msgId, id); refreshDocCard(msgId); renderFiles();
  });
  socket.on('ann-cut', ({ msgId, id, parts }) => {
    const l = S.ann.get(msgId) || [];
    const i = l.findIndex((x) => x.id === id);
    const fresh = parts.filter((p) => !l.some((x) => x.id === p.id));
    if (i >= 0) l.splice(i, 1, ...fresh); else l.push(...fresh);
    S.ann.set(msgId, l);
    const m = S.msgs.get(msgId); if (m) drawAnnOverlay(m);
    window.PMAnn?.event('deleted', msgId, id); refreshDocCard(msgId);
  });
  socket.on('ann-cleared', ({ msgId, by }) => {
    S.ann.delete(msgId);
    const m = S.msgs.get(msgId); if (m) drawAnnOverlay(m);
    window.PMAnn?.event('cleared', msgId, by); refreshDocCard(msgId); renderFiles();
  });
  socket.on('ann-tr', ({ msgId, id, rid, lang, text }) => {
    let s = (S.ann.get(msgId) || []).find((x) => x.id === id); if (!s) return;
    if (rid) { const owner = s; s = (s.replies || []).find((r) => r.id === rid); if (!s) return; s.translations ||= {}; s.translations[lang] = text; window.PMAnn?.event('tr', msgId, owner); return; }
    s.translations ||= {}; s.translations[lang] = text;
    const m = S.msgs.get(msgId); if (m) drawAnnOverlay(m);
    window.PMAnn?.event('tr', msgId, s);
  });
  socket.on('ann-live', (d) => window.PMAnn?.event('live', d.msgId, d));
  socket.on('ann-viewers', ({ msgId, viewers }) => window.PMAnn?.event('viewers', msgId, viewers));
  socket.on('ann-ai', (d) => window.PMAnn?.event('ai', d.msgId, d));

  // ================= MEETING =================
  const chatVisible = () => !S.inCall || (isMobile() ? $('#app').classList.contains('chat-open') : !$('#app').classList.contains('chat-off'));
  function showChat(on) {
    const app = $('#app');
    if (isMobile()) app.classList.toggle('chat-open', on); else app.classList.toggle('chat-off', !on);
    if (on) setTimeout(updateTabBadge, 0);
    if (on) { S.callUnread = 0; $('#cChatBadge').classList.add('hidden'); scrollMsgs(); }
    $('#cChat').classList.toggle('on', on);
  }
  function showStage() { closeDrawers(); if (isMobile()) showChat(false); }
  const callBtn = () => (S.inCall ? showStage() : joinCall());
  $('#btnCall').onclick = () => { closeDrawers(); callBtn(); }; $('#btnCallTop').onclick = callBtn;
  $('#cChat').onclick = () => showChat(!chatVisible());
  $('#btnCloseChat').onclick = () => showChat(false);
  $('#cPeople').onclick = () => (($('#sidebar').classList.contains('open')) ? closeDrawers() : openDrawer());
  $('#cMore').onclick = (e) => {
    openMenu([
      [icon('screen'), t(S.screenOn ? 'call.stopPresent' : 'call.present'), () => setScreen(!S.screenOn)],
      [icon('backdrop'), t('cam.fx'), openCamSetup],
      [icon('captions'), t(S.sttOn ? 'toast.sttOff' : 'toast.sttOn'), () => $('#cStt').click()],
      [icon('smile'), t('call.react'), () => openMenu(['👍', '👏', '❤️', '😂', '😮', '🎉'].map((x) => [x, x, () => socket.emit('emoji', x)]), e.currentTarget)],
      ...cardItems(),
      [icon('panel'), t('tab.notes'), () => openPanel('notes')],
      [icon('settings'), t('set.title'), openSettings],
    ], e.currentTarget);
  };
  let ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
  // Lấy thêm máy chủ trung chuyển (TURN) nếu quản trị đã cài: không có nó, hai người ở hai mạng khác nhau có thể không thấy, không nghe nhau
  async function loadIce() {
    const j = await new Promise((ok) => { const tm = setTimeout(() => ok(null), 5000); socket.emit('ice', (r) => { clearTimeout(tm); ok(r); }); });
    if (j?.iceServers?.length) ICE = { iceServers: j.iceServers }; // không trả lời kịp thì giữ STUN
    SFU.on = !!j?.sfu && !localStorage.getItem('pm_mesh');
  }
  // Trình duyệt chặn tự phát tiếng khi người dùng chưa bấm gì: hiện nút để bật
  let soundAsk = false;
  function playTile(v) {
    if (!v || !v.srcObject) return;
    v.play?.()?.catch((e) => {
      if (e?.name !== 'NotAllowedError' || soundAsk) return;
      soundAsk = true;
      toast(t('call.soundBlocked'), { ms: 60000, actions: [[t('call.soundOn'), () => { soundAsk = false; $$('#grid video, #rtcAudio audio').forEach((x) => x.play?.().catch(() => {})); unlockAudio(); }, 'accent']] });
    });
  }

  async function joinCall() {
    if (!window.isSecureContext) return toast(t('err.https'));
    const iceJob = loadIce();
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      S.micTrack = st.getAudioTracks()[0]; S.micOn = !S.micLocked;
      S.micTrack.enabled = S.micOn;
    } catch { S.micTrack = null; S.micOn = false; toast(t('err.noMicCall'), { ms: 4500 }); }
    if (!SR && !srvStt()) toast(t('err.noStt'), { ms: 6000 });
    // Điện thoại (Android, iPhone): bộ chuyển giọng nói thành chữ của trình duyệt giành micro với cuộc gọi,
    // người khác sẽ không nghe được tiếng mình. Nên mặc định tắt phụ đề trên điện thoại.
    // (nghe ở máy chủ thì không giành micro: điện thoại vẫn bật phụ đề được)
    if (SR && noHover() && !srvStt()) { S.sttOn = false; toast(t('call.sttPhone'), { ms: 9000 }); }
    S.inCall = true; document.body.classList.add('calling'); setTimeout(renderHandBar, 0); sessionStorage.setItem('pm_call', S.roomId); setTimeout(() => dispatchEvent(new Event('resize')), 60);
    const app = $('#app');
    app.classList.add('in-call'); app.classList.add('no-panel');
    $('#stage').classList.remove('hidden');
    closeDrawers();
    showChat(!isMobile() && innerWidth > 980);
    $('#grid').innerHTML = '';
    addTile(S.me.id, true);
    await iceJob;
    socket.emit('update-me', { inCall: true, mic: S.micOn, stt: (!!SR || srvStt()) && S.sttOn });
    S.callReady = true;
    if (SFU.on) { for (const u of S.users.values()) if (u.inCall && u.id !== S.me.id) addTile(u.id); sfuStart(); }
    else for (const u of S.users.values()) if (u.inCall && u.id !== S.me.id) linkTo(u.id);
    unlockAudio();
    refreshControls(); renderCallCard(); startStt(); updateStage(); renderRoom();
  }
  function teardownCall(notify) {
    stopStt(); stopSpeech(); screenPen?.detach(); closeMini(); $('#handBar')?.classList.add('hidden');
    sfuStop(true);
    for (const id of [...S.peers.keys()]) closePeer(id);
    [S.micTrack, S.screenTrack].forEach((tr) => tr?.stop()); camStop();
    Object.assign(S, { micTrack: null, camTrack: null, screenTrack: null, micOn: false, camOn: false, screenOn: false, handOn: false, inCall: false, callReady: false, spotlight: null });
    linkSince.clear(); linkWarned.clear(); asked.clear();
    meters.clear();
    $('#grid').innerHTML = ''; $('#subtitles').innerHTML = '';
    $('#app').classList.remove('in-call', 'chat-off', 'chat-open'); document.body.classList.remove('calling'); dispatchEvent(new Event('resize'));
    closeSide();
    $('#stage').classList.add('hidden');
    $('#presentBanner').classList.add('hidden');
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    if (notify && S.joined) socket.emit('update-me', { inCall: false });
  }
  $('#cLeave').onclick = () => { sessionStorage.removeItem('pm_call'); teardownCall(true); renderCallCard(); toast(t('call.left')); };
  $('#cExpand').onclick = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else $('#stage').requestFullscreen?.().catch(() => showChat(false));
  };
  document.addEventListener('fullscreenchange', () => $('#cExpand').classList.toggle('on', !!document.fullscreenElement));
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { closeMenu(); closeModal(); closeSheet(); $('#lightbox').classList.add('hidden'); }
    if (!S.inCall || !e.ctrlKey) return;
    if (e.key === 'd') { e.preventDefault(); $('#cMic').click(); }
    if (e.key === 'e') { e.preventDefault(); $('#cCam').click(); }
  });

  // tiles
  // iPhone/iPad: Safari không cho trang web giữ camera và hình cuộc gọi khi thu nhỏ hoặc chạy nền
  const appleMobile = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  function addTile(id, isMe = false) {
    if (byId(`tile-${id}`)) return;
    const u = S.users.get(id); if (!u) return;
    const video = h('video', { autoplay: '', playsinline: '' });
    video.muted = true; // tiếng người khác phát qua thẻ audio riêng (#rtcAudio)
    const tile = h('div', { class: `tile${isMe ? ' me' : ''}`, id: `tile-${id}` },
      video, h('div', { class: 'avatar' }, avatar(u, 'lg')),
      h('div', { class: 'label', 'data-hu': isMe ? null : id }, h('span', { class: 'mic' }), h('span', { class: 'nm' }), h('span', { class: 'flag' })),
      h('div', { class: 'tools' },
        h('button', { title: t('call.spotlight'), html: icon('pin'), onclick: () => { S.spotlight = S.spotlight === id ? null : id; updateStage(); } }),
        !isMe ? h('button', { class: 'lm', title: t('menu.localMute'), html: icon('volumeX'), onclick: () => { const x = S.users.get(id); if (x) toggleLocalMute(x); } }) : '',
        !isMe ? h('button', { title: t('people.actions'), html: icon('more'), onclick: (e) => { const x = S.users.get(id); if (x) openUserMenu(x, e.currentTarget); } }) : '',
        h('button', { title: t('call.fullscreen'), html: icon('full'), onclick: () => tile.requestFullscreen?.() }),
        appleMobile()
          ? h('button', { title: t('call.mini'), html: icon('pip'), onclick: () => openMini(id) })
          : h('button', { title: t('call.pip'), html: icon('pip'), onclick: () => video.requestPictureInPicture?.().catch(() => toast(t('err.pip'))) }),
      ));
    $('#grid').append(tile);
    const p = S.peers.get(id); if (p) { video.srcObject = p.stream; playTile(video); }
    if (isMe) { refreshLocalVideo(); watchLevel(id); }
    updateTile(id); layoutGrid(); applyVolumes();
  }
  // ---- Ô hình nhỏ nổi trong trang (iPhone/iPad không chạy được "hình trong hình" của cuộc gọi web) ----
  // Nổi trên mọi phần của trang (chat, danh sách người...), kéo đi đâu cũng được, thả ra thì tự dạt vào mép gần nhất.
  // Chạm một lần: phóng to / thu nhỏ ô. Nút ×: đóng.
  let mini = null;
  function openMini(id) {
    closeMini();
    const u = S.users.get(id); if (!u) return;
    const video = h('video', { autoplay: '', playsinline: '' }); video.muted = true;
    const box = h('div', { class: 'mini-view', role: 'dialog', 'aria-label': t('call.mini') },
      video, h('div', { class: 'mini-av' }, avatar(u, 'lg')),
      h('div', { class: 'mini-name' }),
      h('button', { class: 'mini-x', title: t('call.miniClose'), 'aria-label': t('call.miniClose'), html: icon('x'), onclick: (e) => { e.stopPropagation(); closeMini(); } }));
    document.body.append(box);
    mini = { id, box, video, timer: setInterval(syncMini, 800) };
    const pos = S.miniPos || { x: innerWidth - 12 - box.offsetWidth, y: innerHeight - 120 - box.offsetHeight };
    placeMini(pos.x, pos.y);
    dragMini(box);
    syncMini();
  }
  function closeMini() { if (!mini) return; clearInterval(mini.timer); mini.video.srcObject = null; mini.box.remove(); mini = null; }
  function syncMini() {
    if (!mini) return;
    const u = S.users.get(mini.id);
    if (!S.inCall || !u || !u.inCall) return closeMini();
    const src = $(`#tile-${CSS.escape(mini.id)} video`)?.srcObject || null;
    if (mini.video.srcObject !== src) mini.video.srcObject = src;
    if (src && mini.video.paused) mini.video.play?.().catch(() => {});
    mini.box.classList.toggle('has-video', !!(u.cam || u.screen) && !!src);
    mini.box.classList.toggle('self', mini.id === S.me?.id && !u.screen);
    $('.mini-name', mini.box).textContent = mini.id === S.me?.id ? t('people.you') : u.name;
  }
  function placeMini(x, y) {
    const b = mini.box, w = b.offsetWidth, hh = b.offsetHeight;
    x = Math.max(8, Math.min(innerWidth - w - 8, x)); y = Math.max(8, Math.min(innerHeight - hh - 8, y));
    b.style.left = `${x}px`; b.style.top = `${y}px`; S.miniPos = { x, y };
  }
  function dragMini(box) {
    let sx = 0, sy = 0, ox = 0, oy = 0, moved = false, on = false;
    box.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      on = true; moved = false; sx = e.clientX; sy = e.clientY; ox = box.offsetLeft; oy = box.offsetTop;
      box.setPointerCapture?.(e.pointerId); box.classList.add('dragging');
    });
    box.addEventListener('pointermove', (e) => {
      if (!on) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
      if (moved) placeMini(ox + dx, oy + dy);
    });
    const up = () => {
      if (!on || !mini) return; on = false; box.classList.remove('dragging');
      if (!moved) { // chạm: phóng to / thu nhỏ, giữ ô bám mép đang đứng và không tràn ra ngoài
        const right = box.offsetLeft + box.offsetWidth / 2 > innerWidth / 2;
        box.classList.add('dragging'); box.classList.toggle('big');
        placeMini(right ? innerWidth : box.offsetLeft, box.offsetTop);
        requestAnimationFrame(() => box.classList.remove('dragging'));
        return;
      }
      const left = box.offsetLeft + box.offsetWidth / 2 < innerWidth / 2;
      placeMini(left ? 8 : innerWidth, box.offsetTop); // dạt vào mép gần nhất
    };
    box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  }
  addEventListener('resize', () => mini && placeMini(mini.box.offsetLeft, mini.box.offsetTop));
  function removeTile(id) { closePeer(id); byId(`tile-${id}`)?.remove(); if (S.spotlight === id) S.spotlight = null; layoutGrid(); }
  function updateTile(id) {
    const tile = byId(`tile-${id}`); const u = S.users.get(id);
    if (!tile || !u) return;
    const isMe = id === S.me?.id;
    $('.nm', tile).textContent = isMe ? t('people.you') : u.name;
    $('.flag', tile).textContent = u.lang;
    setIcon($('.mic', tile), u.micLocked ? 'lock' : u.mic ? '' : 'micOff');
    tile.classList.toggle('has-video', !!(u.cam || u.screen));
    tile.classList.toggle('screen-share', !!u.screen);
    tile.classList.toggle('screen', isMe && S.screenOn);
    tile.classList.toggle('local-muted', S.localMuted.has(u.uid));
    const hand = $('.hand', tile);
    if (u.hand && !hand) tile.append(h('div', { class: 'hand', html: icon('hand') }));
    if (!u.hand && hand) hand.remove();
  }
  function layoutGrid() {
    const n = $('#grid').children.length;
    $('#grid').style.setProperty('--n', n);
    $('#grid').style.setProperty('--xcols', n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4);
    $('#grid').style.setProperty('--mcols', n <= 1 ? 1 : 2);
  }
  // Bố cục trình chiếu: màn hình được chia sẻ, người được ghim cho cả phòng, hoặc người mình ghim hiển thị lớn
  const screenPen = window.PMPen?.({ socket, t, h, icon, toast, me: () => S.me, isMod: amMod, roomAllows: () => S.room?.settings?.allowAnnotate !== false });
  function updateStage() {
    if (!S.inCall) return screenPen?.detach();
    const presenter = [...S.users.values()].find((u) => u.inCall && u.screen);
    screenPen?.attach(presenter ? byId(`tile-${presenter.id}`) : null, presenter);
    const roomSpot = S.room?.spotlight ? [...S.users.values()].find((u) => u.uid === S.room.spotlight && u.inCall) : null;
    const featured = (S.spotlight && byId(`tile-${S.spotlight}`) && S.spotlight) || presenter?.id || roomSpot?.id || null;
    $('#grid').classList.toggle('stage', !!featured && $('#grid').children.length > 1);
    $$('#grid .tile').forEach((tl) => tl.classList.toggle('featured', tl.id === `tile-${featured}`));
    const ft = featured && byId(`tile-${featured}`); if (ft && ft !== $('#grid').firstElementChild) $('#grid').prepend(ft);
    $('#presentBanner').classList.toggle('hidden', !presenter);
    if (presenter) $('#presentText').textContent = presenter.id === S.me.id ? t('call.youPresenting') : t('call.presenting', { name: presenter.name });
    $('#spotBanner').classList.toggle('hidden', !roomSpot || !!presenter);
    if (roomSpot) $('#spotText').textContent = t('call.spotAll', { name: roomSpot.id === S.me.id ? t('people.you') : roomSpot.name });
  }
  function refreshLocalVideo() {
    const tile = S.me && byId(`tile-${S.me.id}`); if (!tile) return;
    const tr = S.screenTrack || (S.camOn ? S.camTrack : null);
    $('video', tile).srcObject = tr ? new MediaStream([tr]) : null;
  }
  // Âm lượng: khi bật giọng đọc dịch, giọng gốc người nói ngôn ngữ khác được hạ xuống; người bị tắt tiếng (với riêng mình) = 0
  function applyVolumes() {
    for (const [id, peer] of S.peers) {
      const v = peer.audio; const u = S.users.get(id);
      if (!v || !u) continue;
      v.muted = S.localMuted.has(u.uid);
      v.volume = S.prefs.tts && u.lang !== S.lang && u.stt !== false ? S.prefs.origVol / 100 : 1;
    }
  }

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
    if (!S.inCall) return;
    for (const [id, { an, buf }] of meters) {
      an.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) sum += (v - 128) ** 2;
      byId(`tile-${id}`)?.classList.toggle('speaking', Math.sqrt(sum / buf.length) > 6 && !!S.users.get(id)?.mic);
    }
  }, 150);

  // WebRTC mesh
  // Mỗi cặp người có đúng MỘT bên chủ động mời (bên có mã nhỏ hơn). Trước đây ai vào sau thì mời,
  // nên khi nhiều người bấm vào gần như cùng lúc, có cặp không ai mời ai -> hai người đó không nghe nhau.
  // Thêm một vòng kiểm tra mỗi 3 giây: cặp nào chưa nối được hoặc bị rớt thì tự nối lại.
  const iLead = (id) => !!S.me && S.me.id < id;
  const linkSince = new Map(); // id -> lúc bắt đầu chưa nối được (để báo người dùng nếu quá lâu)
  const linkWarned = new Set();
  const asked = new Map();
  function rtcAudioBox() {
    let box = byId('rtcAudio');
    if (!box) { box = h('div', { id: 'rtcAudio', 'aria-hidden': 'true' }); box.style.cssText = 'position:fixed;width:0;height:0;overflow:hidden'; document.body.append(box); }
    return box;
  }
  function createPeer(id, initiator) {
    closePeer(id);
    const pc = new RTCPeerConnection(ICE);
    // Tiếng phát qua thẻ audio riêng, luôn nằm trong trang: ô hình bị ẩn, bị dựng lại hay đổi bố cục cũng không làm mất tiếng
    const audio = h('audio', { autoplay: '', playsinline: '' });
    rtcAudioBox().append(audio);
    const peer = { pc, stream: new MediaStream(), audio, pending: [], aSender: null, vSender: null, born: Date.now(), since: Date.now() };
    S.peers.set(id, peer);
    if (initiator) {
      peer.aSender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
      peer.vSender = pc.addTransceiver('video', { direction: 'sendrecv' }).sender;
      applyLocalTracks(peer);
    }
    pc.onicecandidate = (e) => e.candidate && S.peers.get(id) === peer && socket.emit('signal', { to: id, data: { candidate: e.candidate } });
    pc.ontrack = (e) => {
      if (S.peers.get(id) !== peer) return;
      peer.stream.addTrack(e.track);
      if (e.track.kind === 'audio') { audio.srcObject = new MediaStream([e.track]); playTile(audio); watchLevel(id); }
      const v = $(`#tile-${CSS.escape(id)} video`);
      if (v && v.srcObject !== peer.stream) v.srcObject = peer.stream;
      if (v) playTile(v);
      applyVolumes();
    };
    pc.onconnectionstatechange = () => {
      peer.since = Date.now();
      if (pc.connectionState === 'connected') { linkSince.delete(id); linkWarned.delete(id); playTile(audio); }
    };
    if (initiator) (async () => {
      try {
        await pc.setLocalDescription(await pc.createOffer());
        if (S.peers.get(id) === peer) socket.emit('signal', { to: id, data: { sdp: pc.localDescription } });
      } catch (err) { console.warn('offer', err); }
    })();
    return peer;
  }
  async function flushCandidates(peer) {
    for (const c of peer.pending.splice(0)) { try { await peer.pc.addIceCandidate(c); } catch { /* ứng viên của kết nối cũ */ } }
  }
  /** Nối (lại) với một người: bên dẫn thì mời ngay, bên kia thì nhắn để bên dẫn mời */
  function linkTo(id) {
    if (!S.callReady || id === S.me?.id) return;
    addTile(id);
    if (iLead(id)) createPeer(id, true);
    else { asked.set(id, Date.now()); socket.emit('signal', { to: id, data: { ring: true } }); }
  }
  setInterval(() => {
    if (!S.inCall || !S.callReady) return;
    const now = Date.now();
    if (SFU.on) return sfuWatch(now);
    for (const u of S.users.values()) {
      if (!u.inCall || u.id === S.me.id) continue;
      const p = S.peers.get(u.id), st = p?.pc.connectionState;
      if (st === 'connected') continue;
      if (!linkSince.has(u.id)) linkSince.set(u.id, now);
      const age = p ? now - p.born : Infinity;
      const bad = !p || st === 'failed' || st === 'closed' || (st === 'disconnected' && now - p.since > 8000) || age > 25000;
      if (bad && age > 4000) {
        if (iLead(u.id)) createPeer(u.id, true);
        else if (now - (asked.get(u.id) || 0) > 12000) { asked.set(u.id, now); socket.emit('signal', { to: u.id, data: { ring: true } }); }
      }
      if (now - linkSince.get(u.id) > 40000 && !linkWarned.has(u.id)) { linkWarned.add(u.id); toast(t('call.noLink', { name: u.name }), { ms: 12000 }); }
    }
  }, 3000);
  function applyLocalTracks(peer) {
    const bl = peer.isSfu ? sfuBlank() : null;
    peer.aSender?.replaceTrack(S.micTrack || bl?.a || null).catch?.(() => {});
    peer.vSender?.replaceTrack(S.screenTrack || (S.camOn ? S.camTrack : null) || bl?.v || null).catch?.(() => {});
    if (peer.vSender && (S.screenTrack || peer.isSfu)) {
      const p = peer.vSender.getParameters(); p.encodings ||= [{}];
      if (p.encodings[0]) { p.encodings[0].maxBitrate = S.screenTrack ? 2_500_000 : 900_000; peer.vSender.setParameters(p).catch(() => {}); }
    }
  }
  function closePeer(id) {
    const p = S.peers.get(id); if (!p) return;
    S.peers.delete(id); meters.delete(id);
    if (p.sfu) { const mids = p.mids, pc = SFU.pc; if (mids.length && SFU.ready) sfuRun(() => pc === SFU.pc && sfuClose(mids)); }
    else try { p.pc.close(); } catch { /* */ }
    p.audio.srcObject = null; p.audio.remove();
  }
  socket.on('signal', async ({ from, data }) => {
    if (!S.inCall || !S.callReady || !data || SFU.on) return;
    let peer = S.peers.get(from);
    try {
      if (data.ring) {
        // bên kia chưa nối được với mình: mình là bên dẫn thì mời lại (trừ khi vừa mời xong)
        const st = peer?.pc.connectionState;
        if (st === 'connected') return;
        if (peer && st !== 'failed' && st !== 'closed' && Date.now() - peer.born < 25000) return; // đang nối dở: để nó nối xong
        addTile(from); createPeer(from, true);
      } else if (data.sdp?.type === 'offer') {
        if (peer && peer.pc.signalingState === 'have-local-offer' && iLead(from)) return; // hai bên cùng mời: bên dẫn giữ lời mời của mình
        addTile(from);
        peer = createPeer(from, false);
        await peer.pc.setRemoteDescription(data.sdp);
        for (const tr of peer.pc.getTransceivers()) {
          tr.direction = 'sendrecv';
          if (tr.receiver.track.kind === 'audio') peer.aSender = tr.sender; else peer.vSender = tr.sender;
        }
        applyLocalTracks(peer);
        await peer.pc.setLocalDescription(await peer.pc.createAnswer());
        if (S.peers.get(from) === peer) socket.emit('signal', { to: from, data: { sdp: peer.pc.localDescription } });
        await flushCandidates(peer);
      } else if (data.sdp && peer) {
        if (peer.pc.signalingState !== 'have-local-offer') return; // câu trả lời cũ, cho kết nối đã thay
        await peer.pc.setRemoteDescription(data.sdp);
        await flushCandidates(peer);
      } else if (data.candidate && peer) {
        if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {}); else peer.pending.push(data.candidate);
      }
    } catch (err) { console.warn('signal', err); }
  });
  const forEachPeer = (fn) => { S.peers.forEach((p) => p.sfu || fn(p)); if (SFU.pub) fn(SFU.pub); };

  // ---------- Cuộc gọi qua máy chủ trung gian Cloudflare (SFU) ----------
  // Mỗi người gửi MỘT luồng tiếng + hình lên Cloudflare, Cloudflare phát lại cho cả phòng.
  // Họp 8-10 người: mỗi máy chỉ gửi 1 luồng thay vì 9, nên điện thoại và 4G vẫn chịu được.
  // Mỗi người có đúng một đường nối (tới Cloudflare): rớt thì nối lại, người khác tự nhận lại luồng mới.
  const SFU = { on: false, pc: null, pub: null, ready: false, gen: 0, born: 0, since: 0, q: Promise.resolve(), mids: new Map(), warned: false };
  const sfuAsk = (q) => new Promise((ok, no) => {
    const tm = setTimeout(() => no(new Error('timeout')), 20000);
    socket.emit('sfu', q, (r) => { clearTimeout(tm); r?.error ? no(new Error(r.error)) : ok(r || {}); });
  });
  // Cloudflare chỉ nhận một lần đàm phán mỗi lúc: xếp hàng mọi thao tác
  const sfuRun = (fn) => (SFU.q = SFU.q.then(fn).catch((e) => console.warn('sfu', e)));
  // Luồng giữ chỗ khi chưa bật micro/camera: Cloudflare cần biết trước có luồng tiếng và luồng hình
  // Tắt camera/micro thì gửi luồng giữ chỗ rất nhẹ (khung đen 1 hình/giây, tiếng im lặng) thay vì ngắt hẳn:
  // Cloudflare chỉ chuyển cho người khác những luồng đang có dữ liệu.
  function blankTrack(kind) {
    if (kind === 'audio') { audioCtx ||= new AudioContext(); return audioCtx.createMediaStreamDestination().stream.getAudioTracks()[0]; }
    const c = document.createElement('canvas'); c.width = 16; c.height = 16;
    const x = c.getContext('2d'), paint = () => { x.fillStyle = '#000'; x.fillRect(0, 0, 16, 16); };
    paint(); const tr = c.captureStream(1).getVideoTracks()[0];
    const tm = setInterval(() => (tr.readyState === 'ended' ? clearInterval(tm) : paint()), 1000);
    return tr;
  }
  function sfuBlank() { if (!SFU.blank || SFU.blank.a.readyState === 'ended') SFU.blank = { a: blankTrack('audio'), v: blankTrack('video') }; return SFU.blank; }
  function sfuStop(end) {
    SFU.gen++; SFU.ready = false; SFU.pub = null; SFU.mids.clear(); SFU.warned = false;
    if (end && SFU.blank) { SFU.blank.a.stop(); SFU.blank.v.stop(); SFU.blank = null; }
    try { SFU.pc?.close(); } catch { /* */ }
    SFU.pc = null; SFU.q = Promise.resolve();
  }
  async function sfuStart() {
    sfuStop();
    const gen = SFU.gen, pc = new RTCPeerConnection({ ...ICE, bundlePolicy: 'max-bundle' });
    Object.assign(SFU, { pc, born: Date.now(), since: Date.now() });
    // đường nối cũ đã bỏ: mọi luồng đã nhận phải xin lại
    for (const p of S.peers.values()) if (p.sfu) { p.ver = p.want = null; p.mids = []; p.got = new Set(); }
    pc.ontrack = (e) => { const m = SFU.mids.get(e.transceiver?.mid); if (m && gen === SFU.gen) sfuGotTrack(m.id, e.track); };
    pc.onconnectionstatechange = () => {
      SFU.since = Date.now();
      if (pc.connectionState === 'connected') { SFU.warned = false; $$('#rtcAudio audio').forEach((a) => playTile(a)); }
    };
    const bl = sfuBlank();
    const a = pc.addTransceiver(S.micTrack || bl.a, { direction: 'sendonly' });
    const v = pc.addTransceiver(S.screenTrack || (S.camOn && S.camTrack) || bl.v, { direction: 'sendonly' });
    SFU.pub = { aSender: a.sender, vSender: v.sender, isSfu: true };
    await sfuRun(async () => {
      await sfuAsk({ a: 'new' });
      if (gen !== SFU.gen) return;
      await pc.setLocalDescription(await pc.createOffer());
      const r = await sfuAsk({ a: 'push', sdp: pc.localDescription, tracks: [{ mid: a.mid, trackName: 'a' }, { mid: v.mid, trackName: 'v' }] });
      if (gen !== SFU.gen) return;
      await pc.setRemoteDescription(r.sdp);
      SFU.ready = true;
    });
    if (gen !== SFU.gen) return;
    if (SFU.pub) applyLocalTracks(SFU.pub);
    if (SFU.ready) for (const u of S.users.values()) sfuSync(u.id);
  }
  function sfuPeer(id) {
    const audio = h('audio', { autoplay: '', playsinline: '' });
    rtcAudioBox().append(audio);
    const p = { sfu: true, pc: null, stream: new MediaStream(), audio, mids: [], got: new Set(), ver: null, want: null, askAt: 0, born: Date.now() };
    S.peers.set(id, p);
    const v = $(`#tile-${CSS.escape(id)} video`); if (v) v.srcObject = p.stream;
    return p;
  }
  /** Nhận luồng của một người (hoặc nhận lại khi người đó nối lại với Cloudflare) */
  function sfuSync(id) {
    const u = S.users.get(id);
    if (!SFU.on || !SFU.ready || !S.callReady || !u?.inCall || !u.sfu || id === S.me?.id) return;
    const p = S.peers.get(id) || sfuPeer(id);
    if (p.ver === u.sfu || p.want === u.sfu) return;
    p.want = u.sfu; p.askAt = Date.now();
    const gen = SFU.gen;
    sfuRun(() => gen === SFU.gen && sfuPull(id, u.sfu, p));
  }
  async function sfuPull(id, ver, p, only) {
    const pc = SFU.pc, gen = SFU.gen;
    if (S.peers.get(id) !== p || p.want !== ver || !SFU.ready) return;
    if (!only) {
      if (p.mids.length) { const old = p.mids; p.mids = []; await sfuClose(old).catch(() => {}); }
      p.stream.getTracks().forEach((tr) => p.stream.removeTrack(tr));
      p.got = new Set();
    }
    let r;
    try { r = await sfuAsk({ a: 'pull', from: id, only }); } catch (e) { p.want = null; throw e; }
    if (gen !== SFU.gen) return;
    const got = (r.tracks || []).filter((x) => x.mid && !x.error);
    for (const x of got) { SFU.mids.set(x.mid, { id, kind: x.trackName }); p.got.add(x.trackName); }
    p.mids = [...p.mids, ...got.map((x) => x.mid)];
    p.tryAt = Date.now();
    if (r.renego && r.sdp) {
      await pc.setRemoteDescription(r.sdp);
      await pc.setLocalDescription(await pc.createAnswer());
      await sfuAsk({ a: 'renego', sdp: pc.localDescription });
    }
    if (gen !== SFU.gen) return;
    if (S.peers.get(id) !== p) { if (p.mids.length) await sfuClose(p.mids).catch(() => {}); return; }
    p.ver = r.ver === ver ? ver : r.ver; // nếu người đó vừa nối lại, vòng kiểm tra sẽ nhận bản mới
    p.want = null;
  }
  async function sfuClose(mids) {
    const pc = SFU.pc; if (!pc || !mids.length) return;
    for (const tr of pc.getTransceivers()) if (mids.includes(tr.mid)) { try { tr.stop(); } catch { /* */ } }
    mids.forEach((m) => SFU.mids.delete(m));
    await pc.setLocalDescription(await pc.createOffer());
    const r = await sfuAsk({ a: 'close', mids, sdp: pc.localDescription });
    if (r.sdp && pc === SFU.pc) await pc.setRemoteDescription(r.sdp);
  }
  function sfuGotTrack(id, track) {
    const p = S.peers.get(id); if (!p) return;
    p.stream.getTracks().filter((x) => x.kind === track.kind).forEach((x) => p.stream.removeTrack(x));
    p.stream.addTrack(track);
    if (track.kind === 'audio') { p.audio.srcObject = new MediaStream([track]); playTile(p.audio); meters.delete(id); watchLevel(id); }
    const v = $(`#tile-${CSS.escape(id)} video`);
    if (v) { v.srcObject = null; v.srcObject = p.stream; playTile(v); }
    applyVolumes();
  }
  function sfuWatch(now) {
    const st = SFU.pc?.connectionState;
    const bad = !SFU.pc || st === 'failed' || st === 'closed' || (st === 'disconnected' && now - SFU.since > 8000) || (!SFU.ready && now - SFU.born > 25000);
    if (bad && now - SFU.born > 5000) return void sfuStart();
    if (!SFU.ready) {
      if (now - SFU.born > 30000 && !SFU.warned) { SFU.warned = true; toast(t('call.sfuSlow'), { ms: 12000 }); }
      return;
    }
    for (const u of S.users.values()) {
      if (!u.inCall || u.id === S.me.id) continue;
      const p = S.peers.get(u.id);
      if (p?.want && now - p.askAt > 20000) p.want = null; // nhận luồng không xong: thử lại
      sfuSync(u.id);
      if (p?.ver === u.sfu && !p.want && p.got.size < 2 && now - (p.tryAt || 0) > 5000) {
        // luồng nào chưa nhận được (ví dụ người đó vừa vào, chưa có dữ liệu): xin lại riêng luồng đó
        const only = ['a', 'v'].filter((n) => !p.got.has(n)), gen = SFU.gen;
        p.want = u.sfu; p.askAt = now; p.tryAt = now;
        sfuRun(() => gen === SFU.gen && sfuPull(u.id, u.sfu, p, only));
      }
      if (p?.ver === u.sfu && p.got.has('a')) { linkSince.delete(u.id); continue; }
      if (!linkSince.has(u.id)) linkSince.set(u.id, now);
      if (now - linkSince.get(u.id) > 40000 && !linkWarned.has(u.id)) { linkWarned.add(u.id); toast(t('call.noLink', { name: u.name }), { ms: 12000 }); }
    }
  }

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
      if (!camSeen && window.PMCam?.supported()) return openCamSetup(); // lần đầu: xem trước rồi mới bật cho mọi người thấy
      if (!await camStart()) return;
      if (!S.inCall) return camStop();
    } else camStop();
    S.camOn = on;
    if (!S.screenOn) forEachPeer(applyLocalTracks);
    refreshLocalVideo(); socket.emit('update-me', { cam: on }); refreshControls();
  }
  // ---------- camera: hình gốc -> phông nền, làm đẹp -> hình gửi đi ----------
  let camSeen = false, camFx = null, camGen = 0;
  const camOpts = () => ({ ...S.prefs.cam, custom: localStorage.getItem('pm_cam_bg') || '' });
  async function camStart() {
    if (S.camRaw?.readyState === 'live') { await camJob; return S.camRaw?.readyState === 'live'; } // hiệu ứng chưa xong thì đợi, không phát hình gốc
    const id = S.prefs.cam.id, size = { width: { ideal: 1280 }, height: { ideal: 720 } };
    const ask = (v) => navigator.mediaDevices.getUserMedia({ video: v });
    let st; try { st = await ask(id ? { ...size, deviceId: { exact: id } } : { ...size, facingMode: 'user' }); }
    catch { try { st = await ask(true); } catch { toast(t('err.noCam')); return false; } } // camera đã chọn không còn cắm: dùng camera khác
    S.camRaw = S.camTrack = st.getVideoTracks()[0];
    // iPhone dừng camera khi trang chạy nền: giữ trạng thái bật, quay lại trang thì tự mở lại camera
    S.camRaw.onended = () => { if (document.hidden && S.camOn) return void camStop(); if (S.camOn) setCam(false); else camStop(); };
    S.onCamOut?.(); await camApply(); return !!S.camRaw;
  }
  function camStop() { camGen++; camFx?.stop(); camFx = null; if (S.camRaw) S.camRaw.onended = null; S.camRaw?.stop(); S.camTrack = S.camRaw = null; }
  function camOut(tr) { S.camTrack = tr; if (S.camOn && !S.screenOn) forEachPeer(applyLocalTracks); if (S.camOn) refreshLocalVideo(); S.onCamOut?.(); }
  let camJob = Promise.resolve();
  function camApply() { return camJob = camApplyNow(); }
  async function camApplyNow() {
    const o = camOpts(), gen = ++camGen;
    if (!S.camRaw) return;
    if (!window.PMCam?.needs(o) || !PMCam.supported()) {
      camOut(S.camRaw);
      if (camFx && S.onCamOut && !camFx.dead) camFx.set(o).catch(() => {}); else { camFx?.stop(); camFx = null; } // đang chọn thử: giữ sẵn, chọn lại là có ngay
      return;
    }
    let fx = camFx;
    try {
      if (fx && !fx.dead) await fx.set(o);
      else { fx = camFx = PMCam.create({ mobile: isMobile(), onFail: () => { if (camFx === fx) camFailed(); } }); await fx.start(S.camRaw, o); }
    } catch (e) { if (camFx === fx && fx && !fx.dead) camFailed(); return; }
    if (camFx === fx && !fx.dead && gen === camGen && S.camTrack !== fx.track) camOut(fx.track);
  }
  // hiệu ứng hỏng giữa chừng: nếu đang dùng phông nền thì tắt camera, không tự phát hình phòng thật cho mọi người
  function camFailed() {
    const hid = S.prefs.cam.bg !== 'none', fx = camFx; camFx = null; fx?.stop();
    Object.assign(S.prefs.cam, { bg: 'none', smooth: 0, bright: 0, warm: 0 }); savePrefs(); toast(t('cam.fail'), { ms: 8000 });
    if (hid && S.camOn) return setCam(false);
    if (S.camRaw) camOut(S.camRaw); S.onCamFail?.();
  }
  async function openCamSetup() {
    if (!S.inCall) return;
    const was = S.camOn; let commit = false;
    const view = h('video', { autoplay: '', playsinline: '', muted: '' }); view.muted = true;
    const wait = h('div', { class: 'cam-wait' }, t('cam.loading'));
    const pic = h('div', { class: 'cam-view' }, view, wait);
    const c = S.prefs.cam, busy = (on) => { wait.classList.toggle('hidden', !on); go.disabled = on && !was; };
    const run = async () => { savePrefs(); busy(true); const job = camApply(); await job; if (job === camJob) busy(false); };
    const grid = h('div', { class: 'cam-bgs', role: 'radiogroup', 'aria-label': t('cam.bg') });
    const file = h('input', { type: 'file', accept: 'image/*', hidden: '' });
    const paint = () => grid.replaceChildren(...[['none', 'cam.none'], ['blur1', 'cam.blur1'], ['blur2', 'cam.blur2'], ...PMCam.BGS.map((b) => [b, `cam.${b}`]), ['custom', 'cam.upload']].map(([k, label]) => {
      const own = k === 'custom' && localStorage.getItem('pm_cam_bg');
      const src = PMCam.BGS.includes(k) ? `/bg/${k}-t.jpg` : own;
      return h('button', { type: 'button', role: 'radio', 'aria-checked': String(c.bg === k), class: `cam-bg ${k}${c.bg === k ? ' on' : ''}`, onclick: () => { if (k === 'custom' && (!own || c.bg === k)) return file.click(); c.bg = k; paint(); run(); } },
        h('span', { class: 'th', html: src ? `<img alt="" src="${src}">` : icon(k === 'none' ? 'videoOff' : k === 'custom' ? 'plus' : 'backdrop') }), h('em', {}, t(label)));
    }));
    file.onchange = async () => {
      const f = file.files[0]; file.value = ''; if (!f) return;
      try {
        const i = await createImageBitmap(f), k = Math.min(1, 1280 / Math.max(i.width, i.height)), cv = h('canvas', { width: Math.round(i.width * k), height: Math.round(i.height * k) });
        cv.getContext('2d').drawImage(i, 0, 0, cv.width, cv.height); localStorage.setItem('pm_cam_bg', cv.toDataURL('image/jpeg', 0.82));
        c.bg = 'none'; await camFx?.set(camOpts()); c.bg = 'custom'; paint(); run();
      } catch { toast(t('toast.uploadFail')); }
    };
    const sliders = [['smooth', 'cam.smooth'], ['bright', 'cam.bright'], ['warm', 'cam.warm']].map(([k, label]) => {
      const r = h('input', { type: 'range', min: 0, max: 100, step: 5, value: c[k] || 0, 'aria-label': t(label) });
      r.oninput = () => { c[k] = +r.value; savePrefs(); camFx && !camFx.dead && PMCam.needs(c) ? camFx.set(camOpts()).catch(() => {}) : run(); };
      return [k, r, h('label', { class: 'cam-sl' }, h('span', {}, t(label)), r)];
    });
    const quick = (v) => () => { sliders.forEach(([k, r]) => { c[k] = v[k]; r.value = v[k]; }); run(); };
    const dev = h('select', { class: 'field sm', 'aria-label': 'Camera' }), devRow = h('label', { class: 'cam-sl hidden' }, h('span', {}, 'Camera'), dev);
    dev.onchange = async () => { c.id = dev.value; savePrefs(); busy(true); const on = S.camOn; camStop(); if (await camStart() && on) { if (!S.screenOn) forEachPeer(applyLocalTracks); refreshLocalVideo(); } busy(false); };
    const go = h('button', { type: 'button', class: 'btn accent lg block', onclick: () => { commit = true; closeSheet(); } }, t(was ? 'cam.done' : 'cam.turnOn'));
    go.disabled = !was; paint();
    S.onCamFail = () => { paint(); sliders.forEach(([k, r]) => { r.value = c[k] || 0; }); };
    S.onCamOut = () => { const tr = S.camTrack; if (tr && view.srcObject?.getVideoTracks()[0] !== tr) view.srcObject = new MediaStream([tr]); };
    S.onSheetClose = async () => {
      S.onCamOut = S.onCamFail = null; view.srcObject = null; $('#sheet').classList.remove('cam');
      if (S.camOn) { if (camFx && !PMCam.needs(camOpts())) { camFx.stop(); camFx = null; } return; }
      if (!commit || !S.inCall || !S.camRaw) return camStop();
      camSeen = true; setCam(true);
    };
    openSheet(t('cam.title'), h('div', { class: 'cam-set' },
      h('div', { class: 'cam-left' }, pic, h('p', { class: 'hint' }, t('cam.private')), go),
      h('div', { class: 'cam-right' }, devRow, h('b', {}, t('cam.bg')), grid, file,
        h('div', { class: 'cam-h' }, h('b', {}, t('cam.beauty')), h('button', { type: 'button', class: 'btn sm', onclick: quick({ smooth: 45, bright: 40, warm: 20 }) }, t('cam.quick')), h('button', { type: 'button', class: 'btn sm', onclick: quick({ smooth: 0, bright: 0, warm: 0 }) }, t('cam.off'))),
        ...sliders.map((x) => x[2]))));
    $('#sheet').classList.add('cam');
    if (!await camStart()) return closeSheet();
    if ($('#sheet').classList.contains('hidden')) { if (!S.camOn) camStop(); return; } // đã đóng trong lúc chờ xin quyền
    S.onCamOut?.(); busy(false);
    const cams = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'videoinput' && d.deviceId);
    if (cams.length > 1) { const cur = S.camRaw?.getSettings().deviceId; dev.replaceChildren(...cams.map((d, i) => h('option', { value: d.deviceId, ...(d.deviceId === cur ? { selected: '' } : {}) }, d.label || `Camera ${i + 1}`))); devRow.classList.remove('hidden'); }
  }
  window.pmCamStats = () => camFx?.stats || null;
  $('#cFx').onclick = openCamSetup; $('#cFx').classList.toggle('hidden', !window.PMCam?.supported());
  async function setScreen(on, ready) {
    if (on) {
      if (!navigator.mediaDevices.getDisplayMedia) return toast(t('err.noScreen'));
      if (!S.room.settings.allowShare && !amMod()) return toast(t('err.shareNotAllowed'));
      try {
        S.screenTrack = (ready || await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false })).getVideoTracks()[0];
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
    setIcon($('#cMic'), S.micLocked ? 'lock' : mic ? 'mic' : 'micOff');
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
  // chia sẻ màn hình một chạm: xin màn hình trước (trình duyệt chỉ cho phép ngay sau cú bấm), rồi mới vào cuộc gọi
  $('#btnShareNow').classList.toggle('hidden', !navigator.mediaDevices?.getDisplayMedia);
  $('#btnShareNow').onclick = async () => {
    if (S.inCall) return setScreen(!S.screenOn);
    if (!S.room?.settings.allowShare && !amMod()) return toast(t('err.shareNotAllowed'));
    let st; try { st = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false }); } catch { return; }
    await joinCall();
    if (!S.inCall) return st.getTracks().forEach((x) => x.stop());
    setScreen(true, st);
  };
  // giữ phím cách để nói, thả ra thì tắt mic lại
  let ptt = false;
  const typingIn = (el) => el?.closest?.('input, textarea, select, button, [contenteditable]');
  addEventListener('keydown', (e) => {
    if (e.code !== 'Space' || e.repeat || ptt || !S.inCall || S.micLocked || S.micOn || typingIn(e.target) || document.body.classList.contains('annot-open')) return;
    e.preventDefault(); ptt = true; setMic(true); toast(t('call.ptt'));
  });
  const pttOff = () => { if (ptt) { ptt = false; setMic(false); } };
  addEventListener('keyup', (e) => { if (e.code === 'Space') pttOff(); }); addEventListener('blur', pttOff);
  $('#cHand').onclick = () => { S.handOn = !S.handOn; socket.emit('update-me', { hand: S.handOn }); refreshControls(); if (S.handOn) toast(t('hand.raisedSelf'), { ms: 4000 }); };
  $('#cStt').onclick = () => {
    if (!SR && !srvStt()) return toast(t('err.noStt'));
    S.sttOn = !S.sttOn; S.sttOn ? startStt() : stopStt(); refreshControls();
    socket.emit('update-me', { stt: S.sttOn });
    toast(S.sttOn && noHover() && !srvStt() ? t('call.sttPhoneOn') : t(S.sttOn ? 'toast.sttOn' : 'toast.sttOff'), { ms: S.sttOn && noHover() && !srvStt() ? 9000 : undefined });
  };
  $('#cTts').onclick = () => { S.prefs.tts = !S.prefs.tts; savePrefs(); applyPrefs(); toast(t(S.prefs.tts ? 'toast.ttsOn' : 'toast.ttsOff')); };

  // lệnh từ chủ phòng / điều phối viên
  socket.on('force', (f) => {
    if ('mic' in f && !f.mic) { if (f.locked) S.micLocked = true; if (S.inCall) setMic(false); if (!f.floor) toast(t(f.locked ? 'force.mutedLocked' : 'force.muted', { by: f.by })); refreshControls(); }
    if (f.micUnlocked) { S.micLocked = false; refreshControls(); if (!f.quiet) toast(t('force.unlocked', { by: f.by })); }
    if (f.floorYou) { S.micLocked = false; S.handOn = false; refreshControls(); beep(); toast(t('floor.you', { by: f.by }), { ms: 15000, actions: [[t('force.unmuteNow'), () => setMic(true), 'accent'], [t('invite.later'), () => {}]] }); }
    if ('speaker' in f) toast(t(f.speaker ? 'hand.speakerOn' : 'hand.speakerOff', { by: f.by }), { ms: 6000 });
    if (f.askUnmute) { S.micLocked = false; refreshControls(); beep(); toast(t('force.askUnmute', { by: f.by }), { ms: 12000, actions: [[t('force.unmuteNow'), () => setMic(true), 'accent'], [t('invite.later'), () => {}]] }); }
    if ('cam' in f && !f.cam && S.camOn) { setCam(false); toast(t('force.cam', { by: f.by })); }
    if ('screen' in f && !f.screen && S.screenOn) { setScreen(false); toast(t(f.replaced ? 'force.screenReplaced' : 'force.screen', { by: f.by })); }
    if ('hand' in f && !f.hand && S.handOn) { S.handOn = false; socket.emit('update-me', { hand: false }); refreshControls(); }
    if (f.leaveCall && S.inCall) { teardownCall(true); renderCallCard(); toast(t('force.ended', { by: f.by }), { ms: 5000 }); }
  });

  // ================= Giơ tay xin phát biểu: thanh thông báo trên màn hình họp =================
  // Ai giơ trước đứng trên, hiện tối đa 3 người; chủ phòng bấm vào một dòng để trao lời cho người đó.
  socket.on('floor', ({ name, id, ended, by }) => {
    if (name) { if (id !== S.me?.id) toast(t(isMod(S.me) || S.me?.speaker ? 'floor.startedMod' : 'floor.started', { name, by }), { ms: 9000 }); }
    else if (ended) toast(t('floor.ended', { name: ended }), { ms: 7000 });
    renderHandBar();
  });
  // Một dải kính mờ mảnh nằm trên hàng tiêu đề (không che khung hình). Chữ dài quá thì chạy ngang, rê chuột / chạm thì dừng.
  function renderHandBar() {
    const bar = $('#handBar'); if (!bar) return;
    const users = [...S.users.values()].filter((u) => u.inCall || u.id === S.me?.id);
    const speaking = users.find((u) => u.floor);
    const hands = users.filter((u) => u.hand).sort((a, b) => (a.handAt || 0) - (b.handAt || 0));
    const canMod = amMod();
    const show = S.inCall && (speaking || hands.length);
    bar.classList.toggle('hidden', !show); $('#stage')?.classList.toggle('has-hands', !!show);
    if (!show) return bar.replaceChildren();
    const chips = () => {
      const out = [];
      if (speaking) {
        const me = speaking.id === S.me?.id;
        out.push(h('span', { class: 'hb-chip floor' }, h('i', { class: 'hb-dot' }), me ? t('floor.youNow') : t('floor.now', { name: speaking.name }),
          canMod ? h('button', { class: 'hb-act', title: t('floor.end'), onclick: () => mod('endFloor') }, t('floor.end')) : ''));
      }
      hands.slice(0, 3).forEach((u, i) => {
        const me = u.id === S.me?.id, give = canMod && !me;
        out.push(h(give ? 'button' : 'span', { class: `hb-chip${give ? ' act' : ''}`, title: give ? t('hand.giveHint', { name: u.name }) : '', onclick: give ? () => mod('giveFloor', u.id) : null },
          h('b', { class: 'hb-n' }, String(i + 1)), h('span', { class: 'hb-ic', html: icon('hand') }), me ? t('hand.you') : t('hand.row', { name: u.name }),
          give ? h('span', { class: 'hb-act' }, t('hand.give')) : '',
          me ? h('button', { class: 'hb-act', onclick: (e) => { e.stopPropagation(); $('#cHand').click(); } }, t('menu.lowerHand')) : ''));
      });
      if (hands.length > 3) out.push(h('span', { class: 'hb-chip more' }, t('hand.more', { n: hands.length - 3 })));
      return out;
    };
    const track = h('div', { class: 'hb-track' }, h('div', { class: 'hb-seq' }, ...chips()));
    bar.replaceChildren(track);
    requestAnimationFrame(() => { // dài hơn dải thì cho chạy ngang, nối vòng liền mạch
      const seq = track.firstChild;
      if (!seq || seq.scrollWidth <= bar.clientWidth - 8) return;
      track.append(h('div', { class: 'hb-seq', 'aria-hidden': 'true' }, ...chips()));
      track.classList.add('run');
      track.style.setProperty('--hb-dur', `${Math.max(8, Math.round(seq.scrollWidth / 45))}s`);
    });
  }
  addEventListener('resize', () => { if (!$('#handBar')?.classList.contains('hidden')) renderHandBar(); });

  // ================= Speech-to-text =================
  let rec = null, recWanted = false, segN = 0, ver = 0, lastInterim = 0, interimTimer = null;
  const newSeg = () => `${Date.now().toString(36)}${(segN++).toString(36)}`;
  let curSeg = newSeg();
  function startStt() {
    if (srvStt()) return srvStart();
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
    rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { S.sttOn = false; recWanted = false; socket.emit('update-me', { stt: false }); refreshControls(); toast(t('err.sttDenied')); } };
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
  function stopStt() { srvStop(); recWanted = false; clearTimeout(interimTimer); try { rec?.abort(); } catch { /* */ } rec = null; }

  // ---- Nghe giọng ở máy chủ (ElevenLabs/OpenAI) ----
  // Trình duyệt chỉ đo lúc nào đang nói, cắt tiếng thành từng câu (ngừng ~0,7 giây) và gửi lên máy chủ.
  // Chính xác hơn bộ nghe của trình duyệt, chạy trên mọi trình duyệt và điện thoại, không giành micro với cuộc gọi.
  // Không gửi những lúc im lặng (đỡ tốn phí).
  const srvStt = () => !!S.cfg?.stt && !!window.MediaRecorder && !localStorage.getItem('pm_browser_stt');
  const srv = { on: false, rec: null, track: null, an: null, src: null, buf: null, timer: null, floor: 0.008, last: 0, heard: false, speechMs: 0, silenceMs: 0, segMs: 0 };
  const srvMime = () => ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
  function srvStart() {
    if (srv.on || !S.sttOn || !S.micOn || !S.micTrack || !S.inCall) return;
    try {
      audioCtx ||= new AudioContext(); audioCtx.resume?.();
      srv.src = audioCtx.createMediaStreamSource(new MediaStream([S.micTrack]));
      srv.an = audioCtx.createAnalyser(); srv.an.fftSize = 1024; srv.src.connect(srv.an);
      srv.buf = new Float32Array(srv.an.fftSize);
    } catch { return; }
    Object.assign(srv, { on: true, track: S.micTrack, last: Date.now() });
    srvArm();
    srv.timer = setInterval(srvTick, 50);
  }
  function srvArm() {
    let rec;
    try { rec = new MediaRecorder(new MediaStream([srv.track]), { mimeType: srvMime() || undefined, audioBitsPerSecond: 48000 }); } catch { return void srvStop(); }
    rec.chunks = []; rec.ondataavailable = (e) => e.data?.size && rec.chunks.push(e.data);
    try { rec.start(); } catch { return void srvStop(); }
    Object.assign(srv, { rec, heard: false, speechMs: 0, silenceMs: 0, segMs: 0 });
  }
  /** Kết thúc đoạn đang ghi; send = gửi đi nghe (nếu thật sự có tiếng nói) */
  function srvCut(send) {
    const rec = srv.rec, seg = curSeg, ms = srv.speechMs;
    if (!rec) return;
    srv.rec = null;
    if (send) curSeg = newSeg();
    rec.onstop = () => {
      if (!send || ms < 300 || !rec.chunks.length) return;
      const blob = new Blob(rec.chunks, { type: rec.mimeType || srvMime() || 'audio/webm' });
      blob.arrayBuffer().then((buf) => socket.emit('stt-audio', { seg, mime: blob.type, buf, ms }));
    };
    try { rec.stop(); } catch { /* */ }
    if (srv.on) srvArm();
  }
  function srvTick() {
    if (!srv.on) return;
    if (srv.track !== S.micTrack || !S.micOn || !S.inCall) { srvStop(); return void startStt(); }
    const now = Date.now(), dt = Math.min(1000, now - srv.last); srv.last = now;
    srv.an.getFloatTimeDomainData(srv.buf);
    let sum = 0; for (const v of srv.buf) sum += v * v;
    const rms = Math.sqrt(sum / srv.buf.length), loud = rms > Math.max(0.012, srv.floor * 2.5);
    if (!loud) srv.floor = srv.floor * 0.97 + rms * 0.03; // độ ồn nền của phòng
    srv.segMs += dt;
    if (loud) { srv.speechMs += dt; srv.silenceMs = 0; srv.heard = true; } else srv.silenceMs += dt;
    if (!srv.heard) { if (srv.segMs > 2500) srvCut(false); return; } // chưa nói gì: bỏ đoạn im lặng, ghi lại
    // ngừng ~0,9 giây là hết câu; câu quá ngắn (vài tiếng) thì chờ nối với câu sau để có ngữ cảnh, nghe đúng hơn;
    // nói liền một mạch thì cắt ở chỗ ngừng ngắn sau 15 giây
    const short = srv.speechMs < 1200;
    if ((srv.silenceMs > 900 && !short) || srv.silenceMs > 2200 || (srv.segMs > 15000 && srv.silenceMs > 300) || srv.segMs > 25000) srvCut(true);
  }
  function srvStop() {
    if (!srv.on) return;
    srv.on = false; clearInterval(srv.timer);
    srvCut(srv.heard);
    try { srv.src?.disconnect(); } catch { /* */ }
    Object.assign(srv, { src: null, an: null, track: null });
  }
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
    const u = S.users.get(st.from);
    if (st.trFinal && !st.spoken && S.prefs.tts && S.inCall && st.from !== S.me?.id && !same && st.tr && !st.trError && !(u && S.localMuted.has(u.uid))) {
      st.spoken = true; speak(st.tr, st.from, st);
    }
  }

  // ================= Giọng đọc AI: theo giới tính người nói, tốc độ chỉnh được =================
  const speakerSlot = new Map();
  const slotOf = (id) => { if (!speakerSlot.has(id)) speakerSlot.set(id, speakerSlot.size); return speakerSlot.get(id); };
  const queue = [];
  let playing = null;
  let voices = [];
  if ('speechSynthesis' in window) { voices = speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => (voices = speechSynthesis.getVoices()); }
  function unlockAudio() { const a = new Audio(); a.muted = true; a.play().catch(() => {}); audioCtx ||= new AudioContext(); audioCtx.resume?.(); }

  function speak(text, fromId, st) {
    const u = S.users.get(fromId);
    const gender = S.prefs.listen === 'speaker' ? (st?.voice || u?.voice || 'f') : S.prefs.listen;
    speakItem({ text, fromId, st, slot: slotOf(fromId), gender });
  }
  function speakItem(item) {
    if (S.cfg.tts && S.session) {
      // tải trước âm thanh ngay khi vào hàng đợi -> câu sau nối liền câu trước, không khựng
      const qs = new URLSearchParams({ t: S.session, text: item.text, lang: S.lang, g: item.gender, s: String(item.slot || 0) });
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
      item.audio.playbackRate = Math.min(2, rate);
      item.audio.preservesPitch = true;
      item.audio.onended = done;
      item.audio.onerror = () => { item.audio = null; browserSpeak(item, rate, done); };
      item.audio.play().catch(() => { item.audio = null; browserSpeak(item, rate, done); });
    } else browserSpeak(item, rate, done);
  }
  // Giọng trình duyệt: chọn giọng đúng giới tính + chất lượng cao nhất (Natural/Online/Google)
  const FEM = /female|woman|zira|aria|jenny|hoaimy|xiaoxiao|xiaoyi|nanami|sunhi|denise|katja|elvira|francisca|premwadee|achara|gadis|yasmin|salma|swara|sreymom|keomany|svetlana|dariya|elsa|isabella|samantha|victoria|karen|moira|tessa|linh|mei|kyoko|yuna|sara|emma|ava|michelle|ana\b|libby|sonia|natasha|clara|hortense|amelie|seoyeon|google (?:uk english female|us english|tiếng việt|français|deutsch|español|italiano|日本語|한국의|普通话|bahasa|ไทย|русский)/i;
  const MALE = /\bmale\b|\bman\b|namminh|microsoft an\b|guy|davis|andrew|brian|christopher|eric|roger|steffan|tony|jason|yunxi|yunjian|yunyang|kangkang|keita|ichiro|injoon|hyunsu|henri|conrad|stefan|alvaro|jorge|pablo|niwat|pattara|ardi|osman|madhur|hemant|piseth|chanthavong|dmitry|pavel|antonio|diego|cosimo|hamed|naayf|daniel|\balex\b|\bfred\b|thomas|rishi|aaron|arthur|oliver|ryan|william|george|james|david|\bmark\b|google uk english male/i;
  const voiceGender = (v) => (MALE.test(v.name) && !/female/i.test(v.name) ? 'm' : FEM.test(v.name) ? 'f' : '?');
  function bestVoice(gender) {
    const tag = (BCP47[S.lang] || S.lang).toLowerCase();
    const cands = voices.filter((v) => v.lang.toLowerCase().replace('_', '-').startsWith(S.lang));
    const score = (v) => {
      const g = voiceGender(v);
      return (/natural|neural/i.test(v.name) ? 10 : 0) + (/online/i.test(v.name) ? 6 : 0) + (/google/i.test(v.name) ? 5 : 0)
        + (/premium|enhanced|siri/i.test(v.name) ? 4 : 0) + (v.lang.toLowerCase().replace('_', '-') === tag ? 2 : 0) + (!v.localService ? 1 : 0)
        + (g === gender ? 14 : g === '?' ? 0 : -14);
    };
    const v = cands.sort((a, b) => score(b) - score(a))[0] || null;
    return { v, match: v ? voiceGender(v) === gender : false };
  }
  function browserSpeak(item, rate, done) {
    if (!('speechSynthesis' in window)) return done();
    const u = new SpeechSynthesisUtterance(item.text);
    const { v, match } = bestVoice(item.gender);
    u.lang = BCP47[S.lang]; u.voice = v; u.rate = Math.min(2, rate);
    // máy không có sẵn giọng đúng giới tính cho ngôn ngữ này: chỉnh cao độ để gần giọng nam / nữ
    u.pitch = match ? 1 : item.gender === 'm' ? 0.62 : 1.3;
    u.onend = u.onerror = done;
    speechSynthesis.speak(u);
  }
  function stopSpeech() {
    queue.length = 0;
    if (playing?.audio) { playing.audio.pause(); playing.audio = null; }
    playing = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }

  // ================= Biên bản AI =================
  let mnBusy = false, mnTimer = null;
  function scheduleMinutes() { clearTimeout(mnTimer); mnTimer = setTimeout(() => loadMinutes(false), 25000); }
  function loadMinutes(force) {
    if (!S.joined || mnBusy) return;
    mnBusy = true; clearTimeout(mnTimer);
    $('#btnMinutes').disabled = true;
    $('#mnStatus').textContent = t('mn.working');
    $('#minutesBox').classList.add('busy');
    socket.timeout(120000).emit('minutes', { force }, (err, res) => {
      mnBusy = false; $('#btnMinutes').disabled = false; $('#minutesBox').classList.remove('busy');
      if (err || !res) { $('#mnStatus').textContent = t('mn.fail'); return; }
      if (res.error) {
        $('#mnStatus').textContent = '';
        if (!S.minutes) renderMinutes(null, res.error);
        else $('#mnStatus').textContent = t(res.error === 'empty' ? 'mn.empty' : 'mn.fail');
        return;
      }
      S.minutes = res; renderMinutes(res);
    });
  }
  function renderMinutes(res, error) {
    const box = $('#minutesBody');
    if (!res) {
      $('#mnStatus').textContent = '';
      box.replaceChildren(h('div', { class: 'mn-empty' }, t(error === 'empty' ? 'mn.emptyLong' : error === 'noai' ? 'mn.noai' : error ? 'mn.fail' : 'mn.intro')));
      return;
    }
    const mn = res.minutes, d = mn.data || {};
    $('#mnStatus').textContent = mn.aiError ? t('mn.aiFail') : mn.ai === false ? t('mn.plain') : t('mn.updated', { time: fmtTime(mn.at) });
    const sec = (title, ...kids) => h('div', { class: 'mn-sec' }, h('h5', {}, title), ...kids);
    const ul = (arr) => (arr?.length ? h('ul', {}, ...arr.map((x) => h('li', {}, x))) : h('p', { class: 'mn-none' }, t('mn.none')));
    const people = Object.values(res.meta.participants || {});
    const pr = { high: t('mn.pHigh'), medium: t('mn.pMed'), low: t('mn.pLow') };
    box.replaceChildren(
      d.title ? h('div', { class: 'mn-title' }, d.title) : '',
      h('div', { class: 'mn-meta' }, `${new Date(res.meta.startedAt).toLocaleString(BCP47[S.lang], { dateStyle: 'medium', timeStyle: 'short' })} · ${t('mn.people', { n: people.length })}`),
      mn.ai === false ? h('p', { class: 'mn-none' }, t(mn.aiError ? 'mn.aiFailLong' : 'mn.noai')) : '',
      d.summary ? sec(t('mn.summary'), h('p', {}, d.summary)) : '',
      d.discussion?.length ? sec(t('mn.discussion'), ...d.discussion.map((x) => h('div', { class: 'mn-topic' }, mn.ai === false ? '' : h('b', {}, x.topic), ul(x.points)))) : '',
      mn.ai === false ? '' : sec(t('mn.decisions'), ul(d.decisions)),
      mn.ai === false ? '' : sec(t('mn.tasks'), d.tasks?.length
        ? h('div', { class: 'mn-tasks' }, ...d.tasks.map((x, i) => h('div', { class: `mn-task${x.owner && x.owner === S.me?.name ? ' mine' : ''}` },
            h('span', { class: 'n' }, i + 1),
            h('div', {}, h('div', { class: 'tk' }, x.task),
              h('div', { class: 'tm' }, h('span', { class: 'own' }, x.owner ? `@${x.owner}` : t('mn.unassigned')), x.deadline ? h('span', {}, `${x.deadline}`) : '', h('span', { class: `pr ${x.priority}` }, pr[x.priority] || x.priority))))))
        : h('p', { class: 'mn-none' }, t('mn.none'))),
      d.open_issues?.length ? sec(t('mn.open'), ul(d.open_issues)) : '',
      d.next_steps ? sec(t('mn.next'), h('p', {}, d.next_steps)) : '');
  }
  $('#btnMinutes').onclick = () => loadMinutes(true);
  $('#btnDocx').onclick = async () => {
    const b = $('#btnDocx'); b.disabled = true;
    try {
      const r = await fetch(`/api/minutes/docx?t=${encodeURIComponent(S.session)}&lang=${S.lang}`);
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'fail');
      const name = decodeURIComponent((r.headers.get('content-disposition') || '').match(/filename="([^"]+)"/)?.[1] || `bien-ban-${S.roomId}.docx`);
      const a = h('a', { href: URL.createObjectURL(await r.blob()), download: name });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { toast(t(e.message === 'empty' ? 'mn.empty' : 'mn.fail')); }
    b.disabled = false;
  };
  renderMinutes(null);

  // ================= Vào trễ: AI tóm tắt phần đã bỏ lỡ =================
  function renderCatchup(late) {
    const box = $('#catchup');
    if (!late || sessionStorage.getItem(`pm_cu_${S.meeting?.id}`)) { box.classList.add('hidden'); return; }
    const out = h('div', { class: 'cu-out hidden' });
    const go = h('button', { class: 'btn sm accent' }, h('span', { html: icon('sparkle') }), t('cu.go'));
    const close = h('button', { class: 'icon-btn sm', html: icon('x'), title: t('cu.close'), onclick: () => { sessionStorage.setItem(`pm_cu_${S.meeting?.id}`, '1'); box.classList.add('hidden'); } });
    go.onclick = () => {
      go.disabled = true; go.lastChild.textContent = t('cu.working');
      socket.timeout(90000).emit('catchup', null, (err, r) => {
        if (err || !r || r.error) { go.disabled = false; go.lastChild.textContent = t('cu.retry'); toast(t(r?.error === 'noai' ? 'mn.noai' : 'cu.fail')); return; }
        go.remove();
        out.classList.remove('hidden');
        out.replaceChildren(...r.text.split(/\n+/).filter(Boolean).map((ln) => h(ln.startsWith('•') ? 'li' : 'p', {}, ln.replace(/^•\s*/, ''))));
      });
    };
    box.replaceChildren(h('div', { class: 'cu-head' }, h('span', { class: 'cu-ic', html: icon('sparkle') }),
      h('div', { class: 'cu-tx' }, h('b', {}, t('cu.title', { n: late })), h('small', {}, t('cu.hint'))), go, close), out);
    box.classList.remove('hidden');
  }

  // ================= Hỏi AI về các cuộc họp của phòng =================
  $('#askForm').onsubmit = (e) => {
    e.preventDefault();
    const q = $('#askInput').value.trim(); if (!q) return;
    const out = $('#askOut'), btn = $('#askForm button');
    out.classList.remove('hidden');
    out.replaceChildren(h('div', { class: 'ask-q' }, q), h('div', { class: 'ask-a busy' }, h('span', { class: 'spin' }), t('ask.working')));
    btn.disabled = true;
    socket.timeout(120000).emit('ask-ai', { q }, (err, r) => {
      btn.disabled = false;
      const a = out.querySelector('.ask-a'); a.classList.remove('busy');
      if (err || !r || r.error) { a.textContent = t(r?.error === 'noai' ? 'ask.noai' : r?.error === 'limit' ? 'ask.limit' : 'ask.fail'); return; }
      a.replaceChildren(...r.text.split(/\n+/).filter(Boolean).map((ln) => h('p', {}, ln)));
      $('#askInput').value = '';
    });
  };

  // ================= Việc cần làm (từ biên bản) =================
  socket.on('tasks', (list) => { S.tasks = list || []; renderTasks(); });
  const myTask = (x) => (x.ownerUid ? x.ownerUid === S.me?.uid : x.owner && x.owner === S.me?.name);
  const dueText = (x) => (x.dueAt ? new Date(x.dueAt).toLocaleDateString(BCP47[S.lang], { weekday: 'short', day: 'numeric', month: 'numeric' }) : x.deadline || '');
  function renderTasks() {
    const list = S.tasks || [];
    const open = list.filter((x) => !x.done).length;
    $('#tkStatus').textContent = list.length ? t('tk.count', { open, n: list.length }) : '';
    if (!list.length) { $('#taskList').replaceChildren(h('div', { class: 'mn-empty' }, t(amMod() ? 'tk.emptyMod' : 'tk.empty'))); return; }
    const now = Date.now();
    const sorted = [...list].sort((a, b) => (a.done - b.done) || ((a.dueAt || 9e15) - (b.dueAt || 9e15)));
    $('#taskList').replaceChildren(...sorted.map((x) => {
      const can = amMod() || myTask(x);
      const late = !x.done && x.dueAt && x.dueAt < now, soon = !x.done && x.dueAt && !late && x.dueAt - now < 864e5;
      const cb = h('input', { type: 'checkbox', checked: x.done ? '' : null, disabled: can ? null : '', onchange: () => socket.emit('task-update', { id: x.id, done: cb.checked }) });
      return h('div', { class: `tk-row${x.done ? ' done' : ''}${myTask(x) ? ' mine' : ''}` },
        h('label', { class: 'tk-cb' }, cb, h('span')),
        h('div', { class: 'tk-main' }, h('div', { class: 'tk' }, x.task),
          h('div', { class: 'tm' }, h('span', { class: 'own' }, x.owner ? `@${x.owner}` : t('mn.unassigned')),
            dueText(x) ? h('span', { class: `due${late ? ' late' : soon ? ' soon' : ''}` }, `${dueText(x)}${late ? ` · ${t('tk.late')}` : ''}`) : '',
            x.email ? h('span', { class: 'ch', title: x.email, html: icon('mail') }) : '',
            x.phone ? h('span', { class: 'ch zalo', title: `Zalo ${x.phone}` }, 'Zalo') : '',
            x.remindedAt ? h('span', { class: 'ch ok', title: t('tk.reminded'), html: icon('check') }) : '')),
        amMod() ? h('button', { class: 'icon-btn sm', title: t('tk.edit'), html: icon('edit'), onclick: () => editTask(x) }) : '');
    }));
  }
  function editTask(x = null) {
    const f = (ph, v, type = 'text') => h('input', { class: 'field', type, placeholder: ph, value: v || '' });
    const task = h('textarea', { class: 'field', rows: '2', placeholder: t('tk.taskPh') }); task.value = x?.task || '';
    const owner = f(t('tk.ownerPh'), x?.owner);
    const due = f('', x?.dueAt ? new Date(x.dueAt + 7 * 3600e3).toISOString().slice(0, 10) : '', 'date');
    const email = f('ten@congty.vn', x?.email, 'email');
    const phone = f('09xx xxx xxx', x?.phone ? `0${x.phone.slice(2)}` : '', 'tel');
    // gợi ý người phụ trách từ danh sách người trong phòng
    const dl = h('datalist', { id: 'tkPeople' }, ...[...S.users.values()].map((u) => h('option', { value: u.name })));
    owner.setAttribute('list', 'tkPeople');
    const status = h('div', { class: 'err', style: 'min-height:16px' });
    const save = h('button', { class: 'btn accent block' }, t('tk.save'));
    save.onclick = () => {
      const body = { task: task.value, owner: owner.value, due: due.value, deadline: due.value ? '' : x?.deadline || '', email: email.value, phone: phone.value };
      if (!body.task.trim()) { status.textContent = t('tk.needTask'); return; }
      if (email.value && !email.checkValidity()) { status.textContent = t('tk.badEmail'); return; }
      save.disabled = true;
      const done = (r) => { save.disabled = false; if (r?.error) { status.textContent = t('tk.fail'); return; } closeSheet(); };
      if (x) socket.emit('task-update', { id: x.id, ...body }, done); else socket.emit('task-add', body, done);
    };
    const kids = [
      h('label', { class: 'fl' }, t('tk.task')), task,
      h('div', { class: 'row' }, h('div', {}, h('label', { class: 'fl' }, t('tk.owner')), owner, dl), h('div', {}, h('label', { class: 'fl' }, t('tk.due')), due)),
      h('p', { class: 'hint' }, t('tk.remindHint')),
      h('div', { class: 'row' }, h('div', {}, h('label', { class: 'fl' }, 'Email'), email), h('div', {}, h('label', { class: 'fl' }, t('tk.zalo')), phone)),
      S.meeting?.zalo ? '' : h('p', { class: 'hint' }, t('tk.noZalo')),
      status, save,
    ];
    if (x) {
      kids.push(h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'btn block', onclick: () => socket.emit('task-remind', { id: x.id }, (r) => toast(t(r?.ok ? 'tk.remindSent' : r?.error === 'nocontact' ? 'tk.noContact' : 'tk.fail'))) }, h('span', { html: icon('mail') }), t('tk.remindNow')),
        h('button', { class: 'btn block danger', onclick: () => { if (confirm(t('tk.confirmDel'))) { socket.emit('task-del', { id: x.id }); closeSheet(); } } }, t('tk.del'))));
    }
    openSheet(t(x ? 'tk.editTitle' : 'tk.addTitle'), ...kids);
  }
  $('#btnTaskAdd').onclick = () => editTask(null);
  $('#btnTasksFromMn').onclick = () => {
    const b = $('#btnTasksFromMn'); b.disabled = true;
    $('#tkStatus').textContent = t('tk.extracting');
    socket.timeout(150000).emit('tasks-from-minutes', null, (err, r) => {
      b.disabled = false; renderTasks();
      if (err || !r || r.error) return toast(t(r?.error === 'empty' ? 'mn.empty' : 'tk.fail'));
      toast(r.added ? t('tk.added', { n: r.added }) : t('tk.noneNew'));
    });
  };

  $('#btnExport').onclick = () => {
    const lines = [`${S.room?.title || S.roomId} — PolyMeet`, `${new Date().toLocaleString(BCP47[S.lang])} · ${NATIVE[S.lang]}`, ''];
    const pins = (S.room?.pins || []).map((id) => S.msgs.get(id)).filter((m) => m && !m.deleted);
    if (pins.length) { lines.push(`== ${t('tab.pins')} ==`); pins.forEach((m) => lines.push(`- ${m.name}: ${displayText(m) || m.text || m.file?.name}`)); lines.push(''); }
    lines.push(`== ${t('tab.notes')} ==`);
    for (const st of S.transcript) {
      lines.push(`[${fmtTime(st.ts)}] ${st.name}: ${st.tr ?? st.orig}`);
      if (st.srcLang !== S.lang) lines.push(`    (${st.srcLang}) ${st.orig}`);
    }
    lines.push('', '== Chat ==');
    for (const m of S.msgs.values()) {
      if (m.type === 'system' || m.dm || m.deleted || m.pending) continue;
      lines.push(`[${fmtTime(m.ts)}] ${m.name}: ${m.type === 'file' ? `[file] ${m.file.name} ${location.origin}${m.file.url}${m.text ? ` — ${displayText(m) ?? m.text}` : ''}` : displayText(m) ?? m.text}`);
      if (m.text && m.lang !== S.lang) lines.push(`    (${m.lang}) ${m.text}`);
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

  // Vuốt quay lại (iPhone) hoặc bấm Back khi đang trong phòng: không rời cuộc họp, chỉ nhắc dùng nút Rời.
  // Mỗi lần vào phòng đặt sẵn một bước "giữ chỗ" trong lịch sử để cú vuốt chỉ quay về bước đó.
  function armBackGuard() { if (!history.state?.pmGuard) history.pushState({ pmGuard: true }, '', location.href); }
  addEventListener('popstate', () => {
    if (S.joined && location.pathname === `/r/${S.roomId}`) { armBackGuard(); toast(t(S.inCall ? 'call.backStay' : 'room.backStay'), { ms: 5000 }); return; }
    if (S.joined) { history.pushState({ pmGuard: true }, '', `/r/${S.roomId}`); toast(t(S.inCall ? 'call.backStay' : 'room.backStay'), { ms: 5000 }); return; }
    location.reload();
  });
  applyPrefs();
  // ================= Cài PolyMeet thành ứng dụng =================
  let installEvt = null;
  const UA = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1); // iPad tự nhận là máy Mac
  const inAppBrowser = /Zalo|FBAN|FBAV|Instagram|Line\//i.test(UA);
  function renderInstall() {
    const can = !standalone() && (installEvt || isIOS || /Android/.test(UA));
    $$('.install-btn').forEach((b) => b.classList.toggle('hidden', !can));
  }
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; renderInstall(); });
  addEventListener('appinstalled', () => { installEvt = null; renderInstall(); $$('.install-btn').forEach((b) => b.classList.add('hidden')); toast(t('app.done')); });
  $$('.install-btn').forEach((b) => { b.onclick = async () => {
    if (installEvt) { const ev = installEvt; installEvt = null; ev.prompt(); await ev.userChoice.catch(() => {}); return renderInstall(); }
    closeModal();
    const steps = inAppBrowser ? [t(isIOS ? 'app.openSafari' : 'app.openChrome')] : isIOS ? [t('app.ios1'), t('app.ios2'), t('app.ios3')] : [t('app.and1'), t('app.and2')];
    openSheet(t('app.install'), h('p', { class: 'lead sm' }, t('app.lead')), h('ol', { class: 'steps' }, ...steps.map((x) => h('li', {}, x))), isIOS ? h('p', { class: 'hint' }, t('app.iosNote')) : '');
  }; });
  renderInstall();
  if ('serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  boot();
})();
