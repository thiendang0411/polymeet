// Vẽ trực tiếp lên màn hình đang chia sẻ. Nét vẽ là dữ liệu riêng đặt đè lên hình, cả phòng cùng thấy.
// Toạ độ lưu theo tỉ lệ 0..1 của màn hình được chia sẻ nên khớp trên mọi cỡ máy.
(() => {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg', W = 1600, FADE = 3500;
  const COLORS = ['#e5281e', '#ff8a00', '#1f9d55', '#1769e0'];
  const el = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const r4 = (n) => Math.round(n * 1e4) / 1e4;

  window.PMPen = (ctx) => {
    const { socket, t, h, icon, toast } = ctx;
    let cur = null; // { sharer, tile, video, svg, bar, H, shapes: Map, live: Map, allow, on }
    let tool = 'pen', color = COLORS[0], pip = null;
    const mine = () => cur && cur.sharer.id === ctx.me()?.id;
    const allowed = () => !!cur && (mine() || ctx.isMod() || (cur.allow && ctx.roomAllows()));

    // ---------- vẽ hình ----------
    function draw(s, H) {
      const P = s.pts.map((v, i) => v * (i % 2 ? H : W)), a = { fill: 'none', stroke: s.color, 'stroke-width': s.tool === 'laser' ? 9 : 6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: `sp-${s.tool}` };
      const g = el('g', { 'data-id': s.id || '' }), halo = { ...a, stroke: '#fff', 'stroke-width': a['stroke-width'] + 5, 'stroke-opacity': 0.75 }; // viền trắng: nổi trên cả nền tối lẫn sáng
      let make;
      if (s.tool === 'rect') make = (x) => el('rect', { ...x, x: Math.min(P[0], P[2]), y: Math.min(P[1], P[3]), width: Math.abs(P[2] - P[0]), height: Math.abs(P[3] - P[1]), rx: 6 });
      else if (s.tool === 'arrow') {
        const k = Math.atan2(P[3] - P[1], P[2] - P[0]), L = Math.min(38, Math.hypot(P[2] - P[0], P[3] - P[1]) * 0.45), tip = (d) => `${P[2] - L * Math.cos(k + d)} ${P[3] - L * Math.sin(k + d)}`;
        make = (x) => el('path', { ...x, d: `M${P[0]} ${P[1]}L${P[2]} ${P[3]}M${tip(0.5)}L${P[2]} ${P[3]}L${tip(-0.5)}` });
      } else make = (x) => { const pts = []; for (let i = 0; i < P.length; i += 2) pts.push(`${P[i]},${P[i + 1]}`); if (pts.length === 1) pts.push(pts[0]); return el('polyline', { ...x, points: pts.join(' ') }); };
      g.append(make(halo), make(a));
      if (s.name) { // tên người vẽ ở đầu nét
        const tx = el('text', { x: Math.min(P[0], W - 160), y: Math.max(30, P[1] - 16), class: 'sp-name', fill: s.color }); tx.textContent = s.name; g.append(tx);
      }
      return g;
    }
    const layers = () => [cur?.svg, pip && !pip.win.closed ? pip.svg : null].filter(Boolean);
    function paint() {
      if (!cur) return;
      const all = [...cur.shapes.values(), ...cur.live.values()];
      for (const svg of layers()) { svg.setAttribute('viewBox', `0 0 ${W} ${cur.H}`); svg.replaceChildren(...all.map((s) => draw(s, cur.H))); }
    }
    let queued = 0;
    const later = () => { if (!queued) queued = requestAnimationFrame(() => { queued = 0; paint(); }); };

    // ---------- thanh công cụ ----------
    function renderBar() {
      if (!cur) return;
      const ok = allowed(); if (!ok) cur.on = false;
      cur.tile.classList.toggle('drawing', cur.on); cur.svg.classList.toggle('on', cur.on);
      const btn = (k, label, fn, cls = '') => h('button', { type: 'button', class: `sp-b ${cls}`, title: label, 'aria-label': label, 'aria-pressed': cls.includes('sel') ? 'true' : null, html: icon(k), onclick: (e) => { e.currentTarget.blur(); fn(); } });
      const kids = [];
      if (ok) kids.push(h('button', { type: 'button', class: `sp-main${cur.on ? ' sel' : ''}`, 'aria-pressed': String(cur.on), onclick: (e) => { e.currentTarget.blur(); cur.on = !cur.on; renderBar(); } }, h('span', { html: icon('edit') }), h('span', {}, t(cur.on ? 'pen.done' : 'pen.draw'))));
      if (cur.on) {
        for (const [k, ic] of [['pen', 'edit'], ['arrow', 'penArrow'], ['rect', 'penRect'], ['laser', 'penLaser']]) kids.push(btn(ic, t(`pen.${k}`), () => { tool = k; renderBar(); }, tool === k ? 'sel' : ''));
        for (const c of COLORS) kids.push(h('button', { type: 'button', class: `sp-c${c === color ? ' sel' : ''}`, style: `--c:${c}`, title: t('pen.color'), 'aria-label': `${t('pen.color')} ${COLORS.indexOf(c) + 1}`, onclick: (e) => { e.currentTarget.blur(); color = c; renderBar(); } }));
        kids.push(btn('penUndo', t('pen.undo'), undo), btn('trash', t(mine() || ctx.isMod() ? 'pen.clearAll' : 'pen.clearMine'), clear));
      }
      if (mine()) {
        kids.push(btn(cur.allow ? 'users' : 'lock', t(cur.allow ? 'pen.allowOn' : 'pen.allowOff'), () => socket.emit('sd-allow', { on: !cur.allow }), cur.allow ? '' : 'off'));
        if ('documentPictureInPicture' in window) kids.push(btn('pip', t('pen.float'), float, pip ? 'sel' : ''));
      }
      cur.bar.replaceChildren(...kids); cur.bar.classList.toggle('hidden', !kids.length);
    }
    const undo = () => { const last = [...cur.shapes.values()].filter((s) => s.uid === ctx.me().uid && s.tool !== 'laser').pop(); if (last) socket.emit('sd-del', { id: last.id }); };
    const clear = () => socket.emit('sd-clear');

    // ---------- thao tác vẽ ----------
    function bind(svg) {
      let d = null, sent = 0, pid = null;
      const at = (e) => { const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse()); return [r4(Math.min(1, Math.max(0, p.x / W))), r4(Math.min(1, Math.max(0, p.y / cur.H)))]; };
      svg.addEventListener('pointerdown', (e) => {
        if (!cur?.on || d || e.button) return; e.preventDefault();
        pid = e.pointerId; try { svg.setPointerCapture(pid); } catch { /* con trỏ đã nhấc */ }
        const p = at(e); d = { id: Math.random().toString(36).slice(2, 12), tool, color, pts: tool === 'pen' || tool === 'laser' ? p : [...p, ...p] }; cur.live.set('me', d); later();
      });
      svg.addEventListener('pointermove', (e) => {
        if (!d || e.pointerId !== pid) return; const p = at(e);
        if (d.pts.length > 2 && (d.tool === 'arrow' || d.tool === 'rect')) d.pts.splice(2, 2, ...p);
        else { const n = d.pts.length; if (Math.hypot(p[0] - d.pts[n - 2], p[1] - d.pts[n - 1]) < 0.002 || n >= 1600) return; d.pts.push(...p); }
        later(); if (Date.now() - sent > 60) { sent = Date.now(); socket.volatile.emit('sd-live', d); }
      });
      const end = (e) => {
        if (!d || e.pointerId !== pid) return; const s = d; d = null; cur?.live.delete('me');
        const shape = s.tool === 'arrow' || s.tool === 'rect', small = shape && Math.hypot(s.pts[2] - s.pts[0], s.pts[3] - s.pts[1]) < 0.008;
        if (small || e.type === 'pointercancel') { socket.emit('sd-live', { end: true }); return later(); }
        add({ ...s, uid: ctx.me().uid }); socket.emit('sd-add', s, (r) => { if (r?.error && cur) { cur.shapes.delete(s.id); later(); toast(t('pen.notAllowed')); } });
      };
      svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
      svg.addEventListener('touchmove', (e) => { if (cur?.on) e.preventDefault(); }, { passive: false });
    }
    function add(s) {
      if (!cur) return; cur.shapes.set(s.id, s); later();
      if (s.tool === 'laser') setTimeout(() => { if (cur?.shapes.delete(s.id)) later(); }, FADE);
    }

    // ---------- cửa sổ nổi cho người chia sẻ: vẫn thấy nét vẽ khi đang ở ứng dụng khác ----------
    async function float() {
      if (pip) return pip.win.close();
      let win; try { win = await documentPictureInPicture.requestWindow({ width: 480, height: Math.round(480 * cur.H / W) }); } catch { return toast(t('err.pip')); }
      const d = win.document, st = d.createElement('style');
      st.textContent = 'body{margin:0;background:#1e2024;overflow:hidden}video,svg{position:fixed;inset:0;width:100%;height:100%;object-fit:contain}.sp-name{font:600 24px "Be Vietnam Pro","Segoe UI",sans-serif;paint-order:stroke;stroke:#fff;stroke-width:6px}';
      d.head.append(st); d.title = t('pen.float');
      const v = d.createElement('video'); v.muted = true; v.autoplay = true; v.srcObject = cur.video.srcObject; const svg = el('svg'); d.body.append(v, svg); v.play?.().catch(() => {});
      pip = { win, svg }; win.addEventListener('pagehide', () => { pip = null; renderBar(); }); renderBar(); paint();
    }

    function detach() { if (!cur) return; cur.svg.remove(); cur.bar.remove(); cur.tile.classList.remove('drawing'); cur.video.removeEventListener('resize', cur.fit); cur = null; pip?.win.close(); pip = null; }
    /** Gọi mỗi khi bố cục cuộc gọi đổi: gắn lớp vẽ vào khung đang chia sẻ, hoặc gỡ ra */
    function attach(tile, sharer) {
      if (!tile || !sharer) return detach();
      if (cur && cur.tile === tile && cur.sharer.id === sharer.id) { cur.sharer = sharer; return renderBar(); }
      detach();
      const video = tile.querySelector('video'), svg = el('svg', { class: 'sp-layer' }), bar = h('div', { class: 'sp-bar' });
      const fit = () => { if (!cur) return; if (video.videoWidth) cur.H = Math.round(W * video.videoHeight / video.videoWidth); svg.setAttribute('viewBox', `0 0 ${W} ${cur.H}`); later(); };
      cur = { sharer, tile, video, svg, bar, fit, H: 900, shapes: new Map(), live: new Map(), allow: true, on: false };
      tile.append(svg, bar); bind(svg); video.addEventListener('resize', fit); fit(); renderBar();
      const was = cur; socket.emit('sd-sync', (r) => { if (cur !== was || !r || r.of !== sharer.id) return; cur.allow = r.allow; r.shapes.forEach((s) => cur.shapes.set(s.id, s)); later(); renderBar(); });
      if (mine() && 'documentPictureInPicture' in window) toast(t('pen.floatHint'), { ms: 9000, actions: [[t('pen.floatOpen'), () => cur && !pip && float(), 'accent']] });
    }

    socket.on('sd-add', (s) => { if (!cur || s.of !== cur.sharer.id) return; cur.live.delete(s.from); if (s.uid === ctx.me()?.uid && cur.shapes.has(s.id)) return; add(s); });
    socket.on('sd-live', (s) => { if (!cur || s.of !== cur.sharer.id) return; if (s.end) cur.live.delete(s.from); else cur.live.set(s.from, s); later(); });
    socket.on('sd-del', ({ ids }) => { if (!cur) return; ids.forEach((id) => cur.shapes.delete(id)); later(); });
    socket.on('sd-allow', ({ on }) => { if (!cur) return; cur.allow = on; if (!on && !allowed()) { cur.live.delete('me'); later(); } renderBar(); });
    socket.on('user-left', ({ id }) => { if (cur?.live.delete(id)) later(); });
    addEventListener('keydown', (e) => {
      if (!cur?.on || e.target.closest?.('input, textarea, [contenteditable]')) return;
      if (e.key === 'Escape') { cur.on = false; renderBar(); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    });
    return { attach, detach };
  };
})();
