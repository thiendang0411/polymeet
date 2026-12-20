// Phim giới thiệu 45 giây: vẽ trên canvas theo thời gian, chữ lấy theo ngôn ngữ của trang.
// PMFilm.draw(ctx, giây, rộng, cao, chữ) vẽ đúng một khung hình, nên vừa chạy trong trang vừa xuất được ra file video.
(() => {
  'use strict';
  const DUR = 45;
  const C = { ink: '#14284b', paper: '#ffffff', mist: '#e4edf8', line: '#c5d4e7', mute: '#4f607c', org: '#ff8a00', soft: '#ffe3bd', green: '#1d7a4d' };
  const FONT = "'Be Vietnam Pro', 'Segoe UI', system-ui, 'Hiragino Sans', 'Noto Sans JP', 'Noto Sans', sans-serif";
  const clamp = (x) => Math.min(1, Math.max(0, x));
  const seg = (t, a, d = 0.6) => { const x = clamp((t - a) / d); return 1 - (1 - x) ** 3; };
  const LINES = [
    { who: 0, vi: 'Lô hàng tháng này giao ngày 20.', ja: '今月分は20日に納品します。', en: 'This month’s shipment arrives on the 20th.' },
    { who: 1, vi: 'Chúng tôi cần ba ngày để kiểm hàng.', ja: '検品に三日かかります。', en: 'We need three days for inspection.' },
  ];
  const PEOPLE = [{ n: 'A', l: 'vi', name: 'Tiếng Việt', c: '#1d6f8a' }, { n: '由', l: 'ja', name: '日本語', c: '#8a3f6b' }, { n: 'E', l: 'en', name: 'English', c: '#3d5a99' }];

  let c;
  const font = (size, weight) => { c.font = `${weight} ${size}px ${FONT}`; };
  function rr(x, y, w, h, r, fill, stroke, lw = 2) {
    c.beginPath(); c.roundRect(x, y, Math.max(0, w), Math.max(0, h), r);
    if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw; c.stroke(); }
  }
  function card(x, y, w, h, r, fill = C.paper) { c.save(); c.shadowColor = 'rgba(20,40,75,.16)'; c.shadowBlur = 34; c.shadowOffsetY = 14; rr(x, y, w, h, r, fill); c.restore(); }
  const words = (s) => (window.Intl?.Segmenter ? [...new Intl.Segmenter(undefined, { granularity: 'word' }).segment(s)].map((x) => x.segment) : s.split(/(?= )/));
  function wrap(s, w) {
    const out = []; let line = '';
    for (const x of words(String(s))) {
      if (line && c.measureText(line + x).width > w && !/^[\s.,!?;:)。、！？）]+$/.test(x)) { out.push(line.trimEnd()); line = x.trimStart(); } else line += x;
    }
    if (line.trim()) out.push(line.trimEnd());
    return out;
  }
  /** Viết chữ tự xuống dòng, tự thu nhỏ nếu quá số dòng cho phép; trả về chiều cao */
  function text(s, x, y, w, size, o = {}) {
    const { weight = 700, color = C.ink, align = 'left', lh = 1.24, lines = 4 } = o;
    let ls;
    for (;;) { font(size, weight); ls = wrap(s, w); if ((ls.length <= lines && ls.every((l) => c.measureText(l).width <= w + 1)) || size < 13) break; size *= 0.94; }
    if (size >= 34 && ls.length > 1) for (let bw = w * 0.95; bw > w * 0.5; bw *= 0.95) { const b = wrap(s, bw); if (b.length > ls.length || b.some((l) => c.measureText(l).width > bw + 1)) break; ls = b; } // chia dòng cho cân
    c.fillStyle = color; c.textBaseline = 'alphabetic'; c.textAlign = align;
    ls.forEach((l, i) => c.fillText(l, align === 'center' ? x + w / 2 : x, y + size * (0.95 + i * lh)));
    return ls.length * size * lh;
  }
  function mid(s, x, y, size, weight, color) { font(size, weight); c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(s, x, y); }
  function avatar(i, x, y, r, talk = 0) {
    if (talk) { c.save(); c.globalAlpha *= 0.35; c.beginPath(); c.arc(x, y, r + 6 + talk * 10, 0, 7); c.fillStyle = C.org; c.fill(); c.restore(); }
    c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = PEOPLE[i].c; c.fill();
    mid(PEOPLE[i].n, x, y + r * 0.06, r * 0.85, 700, '#fff');
  }
  function tick(x, y, r, p) {
    if (p <= 0) return;
    c.save(); c.translate(x, y); c.scale(p, p);
    c.beginPath(); c.arc(0, 0, r, 0, 7); c.fillStyle = C.green; c.fill();
    c.beginPath(); c.moveTo(-r * 0.42, 0); c.lineTo(-r * 0.1, r * 0.34); c.lineTo(r * 0.45, -r * 0.32);
    c.strokeStyle = '#fff'; c.lineWidth = r * 0.2; c.lineCap = c.lineJoin = 'round'; c.stroke(); c.restore();
  }
  const fade = (a, fn) => { if (a <= 0) return; c.save(); c.globalAlpha *= a; fn(); c.restore(); };
  const bg = (W, H, col) => { c.fillStyle = col; c.fillRect(0, 0, W, H); };

  // ---------- bố cục chung: chữ bên trái, hình bên phải (ngang) hoặc chữ trên, hình dưới (dọc) ----------
  const layout = (W, H) => (W > H ? { tx: 84, ty: 0, tw: 420, vx: 590, vy: 84, vw: 606, vh: H - 168, big: 46 } : { tx: 48, ty: 56, tw: W - 96, vx: 48, vy: 314, vw: W - 96, vh: H - 350, big: 40 });
  function caption(T, key, t, W, H, n) {
    const L = layout(W, H), land = W > H;
    fade(seg(t, 0.35, 0.5), () => {
      font(L.big, 700); const hgt = Math.min(6, wrap(T[key], L.tw).length) * L.big * 1.24;
      const y = land ? (H - hgt) / 2 - (n ? 36 : 0) : L.ty;
      if (n) { rr(L.tx, y, 54, 54, 27, C.ink); mid(String(n), L.tx + 27, y + 29, 27, 700, '#fff'); }
      text(T[key], L.tx, y + (n ? 74 : 0), L.tw, L.big, { lines: land ? 6 : 3 });
    });
    return L;
  }

  // ---------- các cảnh ----------
  function hook(T, t, W, H) {
    bg(W, H, C.ink);
    const land = W > H, meet = seg(t, 3.1, 0.9), bw = land ? 366 : 440, cx = (W - bw) / 2;
    const from = land ? [[70, 110], [W - bw - 70, 70], [W - bw - 190, 500]] : [[30, 90], [W - bw - 30, 270], [60, 680]];
    const to = land ? [[64, 452], [457, 452], [850, 452]] : [[cx, 440], [cx, 570], [cx, 700]];
    PEOPLE.forEach((p, i) => {
      const a = seg(t, 0.3 + i * 0.55, 0.5);
      fade(a, () => {
        const x = from[i][0] + (to[i][0] - from[i][0]) * meet, y = from[i][1] + (to[i][1] - from[i][1]) * meet + (1 - a) * 26;
        rr(x, y, bw, 112, 30, meet > 0.5 ? C.org : '#24406f'); avatar(i, x + 54, y + 56, 30);
        text(['Xin chào!', 'こんにちは。', 'Good morning.'][i], x + 102, y + 36, bw - 120, 31, { color: meet > 0.5 ? C.ink : '#fff', lines: 1 });
      });
    });
    fade(seg(t, 0.2) * (1 - seg(t, 2.9, 0.4)), () => text(T['film.hook1'], land ? 84 : 48, land ? 290 : 450, land ? 640 : W - 96, 54, { color: '#fff', lines: 3 }));
    fade(seg(t, 3.6), () => text(T['film.hook2'], land ? 140 : 48, land ? 180 : 130, land ? W - 280 : W - 96, 62, { color: '#fff', align: 'center', lines: land ? 3 : 4 }));
  }
  function create(T, t, W, H) {
    bg(W, H, C.mist);
    const L = caption(T, 'film.s1', t, W, H, 1), a = seg(t, 0.2), h = 470, y = L.vy + (L.vh - h) / 2 + (1 - a) * 50, x = L.vx, w = L.vw;
    fade(a, () => {
      card(x, y, w, h, 34); rr(x + 38, y + 36, 46, 46, 13, C.org); mid('P', x + 61, y + 60, 28, 800, '#fff'); text('PolyMeet', x + 98, y + 42, 300, 28);
      text(T['create.title'], x + 38, y + 116, w - 76, 22, { weight: 600, lines: 1 });
      const typed = [...T['film.sample']], k = Math.floor(clamp((t - 1.1) / 1.9) * typed.length), typing = t > 1 && t < 3.4, press = t > 3.7 && t < 4;
      rr(x + 38, y + 152, w - 76, 70, 18, '#fff', typing ? C.org : C.line, 3);
      text(typed.slice(0, k).join('') + (typing && Math.floor(t * 2) % 2 ? '|' : ''), x + 60, y + 172, w - 120, 26, { weight: 500, lines: 1 });
      c.save(); if (press) { c.translate(x + w / 2, y + 288); c.scale(0.97, 0.97); c.translate(-x - w / 2, -y - 288); }
      rr(x + 38, y + 252, w - 76, 72, 36, C.org); text(T['home.create'], x + 50, y + 273, w - 100, 26, { align: 'center', lines: 1 }); c.restore();
      const g = seg(t, 4.1, 0.5), o = (1 - g) * 20;
      fade(g, () => { rr(x + 38, y + 356 + o, w - 76, 76, 20, '#e3f3ea'); tick(x + 80, y + 394 + o, 18, g); text(T['film.link'], x + 114, y + 379 + o, w - 170, 24, { weight: 600, lines: 1, color: '#12593a' }); });
    });
  }
  function share(T, t, W, H) {
    bg(W, H, C.mist);
    const { vx, vy, vw, vh } = caption(T, 'film.s2', t, W, H, 2), cw = Math.min(310, vw * 0.5), rowH = 128, top = vy + (vh - rowH * 3 - 40) / 2, rx = vx + vw - cw, ly = top + (rowH * 3 + 40) / 2;
    PEOPLE.forEach((p, i) => {
      const a = seg(t, 1 + i * 0.4, 0.7), y = top + i * (rowH + 20) + rowH / 2, b = seg(t, 1.5 + i * 0.4, 0.5), o = (1 - b) * 30;
      if (a > 0) { c.beginPath(); c.moveTo(vx + 140, ly); c.lineTo(vx + 140 + (rx - vx - 140) * a, ly + (y - ly) * a); c.strokeStyle = C.org; c.lineWidth = 5; c.lineCap = 'round'; c.stroke(); }
      fade(b, () => { card(rx + o, y - rowH / 2, cw, rowH, 26); avatar(i, rx + 58 + o, y, 34); text(p.name, rx + 108 + o, y - 16, cw - 168, 25, { weight: 600, lines: 1 }); tick(rx + cw - 36 + o, y, 16, seg(t, 2.2 + i * 0.4, 0.4)); });
    });
    fade(seg(t, 0.3), () => {
      card(vx, ly - 75, 150, 150, 40, C.org); c.save(); c.translate(vx + 75, ly); c.rotate(-0.7); c.strokeStyle = C.ink; c.lineWidth = 11;
      c.beginPath(); c.roundRect(-52, -17, 60, 34, 17); c.stroke(); c.beginPath(); c.roundRect(-8, -17, 60, 34, 17); c.stroke(); c.restore();
    });
  }
  function speak(T, t, W, H) {
    bg(W, H, C.mist);
    const { vx, vy, vw, vh } = caption(T, 'film.s3', t, W, H, 3), gap = 18, h = (vh - gap * 2) / 3, k = t < 5.8 ? 0 : 1, lt = t - (k ? 5.8 : 1.1), line = LINES[k];
    PEOPLE.forEach((p, i) => fade(seg(t, 0.2 + i * 0.15, 0.5), () => {
      const y = vy + i * (h + gap), mine = line.who === i && lt > 0, live = mine && lt < 3.6;
      card(vx, y, vw, h, 28, mine ? C.soft : C.paper);
      avatar(i, vx + 62, y + 58, 34, live ? 0.5 + 0.5 * Math.sin(t * 9) : 0); text(p.name, vx + 116, y + 22, 260, 21, { weight: 600, color: C.mute, lines: 1 });
      if (live) for (let b = 0; b < 9; b++) { const v = 6 + 16 * Math.abs(Math.sin(t * 7 + b * 1.3)); rr(vx + vw - 130 + b * 11, y + 36 - v / 2, 6, v, 3, C.org); }
      if (lt > 0) {
        const s = words(line[p.l]), n = Math.ceil(clamp((lt - (mine ? 0 : 0.35)) / 2) * s.length);
        text(s.slice(0, n).join(''), vx + 116, y + 58, vw - 150, 27, { weight: mine ? 700 : 600, lines: 2 });
      }
    }));
  }
  function files(T, t, W, H) {
    bg(W, H, C.mist);
    const { vx, vy, vw, vh } = caption(T, 'film.s4', t, W, H), pw = vw * 0.66, ph = 500, y = vy + (vh - ph) / 2;
    fade(seg(t, 0.2), () => {
      card(vx, y, pw, ph, 12); rr(vx + 36, y + 38, pw * 0.5, 20, 6, C.ink);
      for (let i = 0; i < 9; i++) rr(vx + 36, y + 88 + i * 34, (pw - 72) * [1, 0.92, 0.97, 0.6, 1, 0.88, 0.95, 1, 0.5][i], 10, 5, '#d3ddeb');
      fade(0.55, () => rr(vx + 32, y + 148, (pw - 72) * 0.97 * seg(t, 1, 0.9), 26, 4, '#ffc24d'));
      const b = clamp((t - 2) / 0.8);
      if (b > 0) { c.beginPath(); c.ellipse(vx + pw * 0.46, y + 230, pw * 0.36, 34, -0.04, -1.4, -1.4 + b * 6.5); c.strokeStyle = '#d1352b'; c.lineWidth = 5; c.lineCap = 'round'; c.stroke(); }
    });
    const n = seg(t, 2.8, 0.5), o = (1 - n) * 24;
    fade(n, () => { const x = vx + vw * 0.52, w = vw * 0.48; card(x, y + 40 + o, w, 138, 20, C.soft); avatar(1, x + 40, y + 78 + o, 20); text(T['film.note'], x + 24, y + 106 + o, w - 48, 20, { weight: 600, lines: 2 }); });
    const g = seg(t, 3.8, 0.6);
    fade(g, () => {
      const x = vx + vw * 0.34, w = vw * 0.66, yy = y + ph - 196 + (1 - g) * 40, cw = w / 3, rh = 44, v = [12400, 8650], sum = (v[0] + v[1]) * clamp((t - 4.5) / 0.9);
      card(x, yy, w, rh * 4, 12); rr(x, yy, w, rh, [12, 12, 0, 0], C.green);
      const cell = [['A', 'B', 'C'], ['01', '240', v[0].toLocaleString('en-US')], ['02', '310', v[1].toLocaleString('en-US')], ['∑', '550', Math.round(sum).toLocaleString('en-US')]];
      cell.forEach((row, r) => row.forEach((s, q) => {
        if (r) { c.strokeStyle = C.line; c.lineWidth = 1.5; c.strokeRect(x + q * cw, yy + r * rh, cw, rh); }
        text(s, x + q * cw + 12, yy + r * rh + 11, cw - 24, 20, { weight: r === 0 || r === 3 ? 700 : 500, color: r ? C.ink : '#fff', align: r ? 'left' : 'center', lines: 1 });
      }));
    });
  }
  function after(T, t, W, H) {
    bg(W, H, C.mist);
    const { vx, vy, vw, vh } = caption(T, 'film.s5', t, W, H), h = 500, y = vy + (vh - h) / 2 + (1 - seg(t, 0.2)) * 50;
    fade(seg(t, 0.2), () => {
      card(vx, y, vw, h, 16); text(T['film.minutes'], vx + 44, y + 40, vw - 88, 32, { lines: 1 });
      for (let i = 0; i < 3; i++) rr(vx + 44, y + 106 + i * 30, (vw - 88) * [1, 0.94, 0.62][i] * seg(t, 0.8 + i * 0.25, 0.6), 11, 5, '#d3ddeb');
      fade(seg(t, 1.7), () => text(T['film.tasks'], vx + 44, y + 218, vw - 88, 24, { lines: 1 }));
      [0, 1, 2].forEach((i) => fade(seg(t, 2 + i * 0.4, 0.5), () => {
        const yy = y + 268 + i * 70;
        rr(vx + 44, yy, vw - 88, 56, 14, C.mist); rr(vx + 62, yy + 16, 24, 24, 7, '#fff', C.line, 3); tick(vx + 74, yy + 28, 13, seg(t, 3.1 + i * 0.35, 0.35));
        rr(vx + 104, yy + 23, (vw - 270) * [0.9, 0.7, 0.8][i], 11, 5, '#9fb1c9'); avatar(i, vx + vw - 78, yy + 28, 19);
      }));
    });
  }
  function end(T, t, W, H) {
    bg(W, H, C.org);
    const s = 120, a = seg(t, 0.2, 0.5), y = H / 2 - 180;
    c.save(); c.translate(W / 2, y + s / 2); c.scale(0.7 + 0.3 * a, 0.7 + 0.3 * a); rr(-s / 2, -s / 2, s, s, 34, C.ink); mid('P', 0, 5, 74, 800, C.org); c.restore();
    fade(a, () => text('PolyMeet', 0, y + s + 24, W, 46, { align: 'center', weight: 800 }));
    fade(seg(t, 0.7), () => text(T['film.end'], W * 0.1, y + s + 104, W * 0.8, 40, { align: 'center', weight: 600, lines: 3 }));
  }
  const SCENES = [[0, hook], [6, create], [12.5, share], [18.5, speak], [29.5, files], [36.2, after], [41.5, end]];
  function draw(ctx, t, W, H, T) {
    c = ctx; let i = SCENES.length - 1; while (i && t < SCENES[i][0]) i--;
    const [at, fn] = SCENES[i], p = i ? seg(t, at, 0.55) : 1;
    if (p < 1) { c.save(); SCENES[i - 1][1](T, t - SCENES[i - 1][0], W, H); c.restore(); }
    c.save(); if (p < 1) { c.beginPath(); c.rect(W * (1 - p), 0, W * p, H); c.clip(); }
    fn(T, t - at, W, H); c.restore();
  }

  /** Trình phát trong trang */
  function mount(root, T) {
    const cv = root.querySelector('canvas'), btn = root.querySelector('.f-play'), bar = root.querySelector('input'), time = root.querySelector('.f-time');
    let t = 5.4, on = false, last = 0, size = [1280, 720], begun = false; // chưa phát: hiện cảnh "ai cũng hiểu nhau" làm ảnh bìa
    let seen = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const fmt = (s) => `0:${String(Math.floor(s)).padStart(2, '0')}`;
    function paint() {
      const g = cv.getContext('2d'), k = cv.width / size[0]; g.setTransform(k, 0, 0, k, 0, 0); draw(g, t, size[0], size[1], T);
      const at = begun ? t : 0; bar.value = at; bar.setAttribute('aria-valuetext', fmt(at)); time.textContent = `${fmt(at)} / ${fmt(DUR)}`;
    }
    function fit() {
      const w = cv.clientWidth || root.clientWidth, k = Math.min(devicePixelRatio || 1, 2);
      size = w < 620 ? [720, 900] : [1280, 720]; cv.style.aspectRatio = `${size[0]}/${size[1]}`;
      const pw = Math.round(w * k), ph = Math.round(pw * size[1] / size[0]); if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; } paint();
    }
    function loop(now) { if (!on) return; t = Math.min(DUR, t + Math.min(0.1, (now - last) / 1000)); last = now; paint(); if (t >= DUR) return set(false); requestAnimationFrame(loop); }
    function set(v) {
      if (v && (!begun || t >= DUR)) { t = 0; begun = true; }
      const start = v && !on; on = v; root.classList.toggle('playing', v); btn.setAttribute('aria-label', v ? T['film.pause'] : T['film.play']);
      if (start) { last = performance.now(); requestAnimationFrame(loop); }
    }
    const toggle = () => { seen = true; set(!on); };
    btn.onclick = toggle; cv.onclick = toggle;
    bar.max = DUR; bar.step = 0.1; bar.oninput = () => { const v = Number(bar.value); begun = true; seen = true; set(false); t = v; paint(); };
    // tự phát một lần khi phim vào tầm nhìn; cuộn khỏi thì dừng
    new IntersectionObserver(([e]) => { if (e.intersectionRatio >= 0.6 && !seen) { seen = true; set(true); } else if (!e.isIntersecting && on) set(false); }, { threshold: [0, 0.6] }).observe(cv);
    new ResizeObserver(fit).observe(root);
    Promise.all([500, 600, 700, 800].map((w) => document.fonts.load(`${w} 30px 'Be Vietnam Pro'`, 'Tiếng Việt ặ'))).then(paint, () => {});
    set(false); fit();
    return { seek: (s) => { begun = true; seen = true; set(false); t = s; paint(); }, play: () => { seen = true; t = 0; begun = true; set(true); } };
  }
  window.PMFilm = { draw, mount, DUR };
})();
