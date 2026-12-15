/* PolyMeet — chú thích trực tiếp lên ảnh, realtime cho cả phòng.
   Bút vẽ, bút dạ quang, gạch dưới, mũi tên, khung, khoanh tròn, chữ (tự dịch), ghim bình luận (tự dịch),
   bút laser, tẩy, hoàn tác, phóng to/thu nhỏ/kéo, thấy con trỏ & nét đang vẽ của người khác, tải về, gửi bản đã chú thích vào chat. */
(() => {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); return e; };
  const pairs = (p) => { const out = []; for (let i = 0; i + 1 < p.length; i += 2) out.push(`${p[i]},${p[i + 1]}`); return out.join(' '); };
  const COLORS = ['#ff3b30', '#ff9f0a', '#ffd60a', '#34c759', '#0a84ff', '#af52de', '#1d1d1f', '#ffffff'];
  const SIZES = [3, 6, 12];
  const wrapLines = (txt, n = 28) => {
    const out = []; let line = '';
    for (const w of String(txt).split(/\s+/)) { if ((line + ' ' + w).trim().length > n && line) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); }
    if (line) out.push(line);
    return out.slice(0, 6);
  };

  /** Vẽ 1 hình thành phần tử SVG (toạ độ theo pixel ảnh gốc) */
  function shapeEl(s, textFor) {
    const p = s.pts || [];
    const base = { 'data-id': s.id, class: 'shp', stroke: s.color, 'stroke-width': s.w, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    switch (s.tool) {
      case 'pen': return sv('polyline', { ...base, points: pairs(p) });
      case 'hl': return sv('polyline', { ...base, points: pairs(p), 'stroke-opacity': 0.38, 'stroke-linecap': 'square', class: 'shp hl' });
      case 'line': return sv('line', { ...base, x1: p[0], y1: p[1], x2: p[2], y2: p[3] });
      case 'arrow': {
        const g = sv('g', { 'data-id': s.id, class: 'shp' });
        const [x1, y1, x2, y2] = p; const a = Math.atan2(y2 - y1, x2 - x1); const L = Math.max(s.w * 3.6, 12);
        g.append(sv('line', { ...base, 'data-id': s.id, x1, y1, x2: x2 - Math.cos(a) * L * 0.6, y2: y2 - Math.sin(a) * L * 0.6 }));
        g.append(sv('polygon', { 'data-id': s.id, fill: s.color, stroke: s.color, 'stroke-width': s.w * 0.4, 'stroke-linejoin': 'round',
          points: `${x2},${y2} ${x2 - L * Math.cos(a - 0.45)},${y2 - L * Math.sin(a - 0.45)} ${x2 - L * Math.cos(a + 0.45)},${y2 - L * Math.sin(a + 0.45)}` }));
        return g;
      }
      case 'rect': return sv('rect', { ...base, x: Math.min(p[0], p[2]), y: Math.min(p[1], p[3]), width: Math.abs(p[2] - p[0]), height: Math.abs(p[3] - p[1]), rx: s.w, fill: s.color, 'fill-opacity': 0.07 });
      case 'ellipse': return sv('ellipse', { ...base, cx: (p[0] + p[2]) / 2, cy: (p[1] + p[3]) / 2, rx: Math.abs(p[2] - p[0]) / 2, ry: Math.abs(p[3] - p[1]) / 2, fill: s.color, 'fill-opacity': 0.07 });
      case 'text': {
        const fs = s.w;
        const t = sv('text', { 'data-id': s.id, class: 'shp txt', x: p[0], y: p[1], fill: s.color, 'font-size': fs, 'font-weight': 700,
          'font-family': 'Be Vietnam Pro, Arial, sans-serif', stroke: s.color === '#ffffff' ? '#1d1d1f' : '#ffffff', 'stroke-width': fs / 6, 'paint-order': 'stroke', 'dominant-baseline': 'hanging' });
        wrapLines(textFor(s)).forEach((ln, i) => { const ts = sv('tspan', { x: p[0], dy: i ? fs * 1.2 : 0 }); ts.textContent = ln; t.append(ts); });
        return t;
      }
      case 'pin': {
        const r = s.w;
        const g = sv('g', { 'data-id': s.id, class: 'shp pin' });
        g.append(sv('circle', { 'data-id': s.id, cx: p[0], cy: p[1], r, fill: s.color, stroke: '#fff', 'stroke-width': r / 4 }));
        const n = sv('text', { 'data-id': s.id, x: p[0], y: p[1], 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: s.color === '#ffffff' || s.color === '#ffd60a' ? '#1d1d1f' : '#fff', 'font-size': r * 1.1, 'font-weight': 800, 'font-family': 'Arial, sans-serif' });
        n.textContent = s.n || '•'; g.append(n);
        const tt = sv('title'); tt.textContent = `${s.name}: ${textFor(s)}`; g.append(tt);
        return g;
      }
      default: return sv('g');
    }
  }
  function svg(shapes, W, H, textFor) {
    const el = sv('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none' });
    for (const s of shapes) el.append(shapeEl(s, textFor));
    return el;
  }

  // ================= Trình chú thích =================
  let E = null; // phiên đang mở

  function open(ctx, m) {
    if (E) close();
    const { t, h, icon, socket } = ctx;
    const S = ctx.S;
    const root = document.getElementById('annot');
    const canEdit = ctx.canEdit(m);
    E = { ctx, m, W: 0, H: 0, scale: 1, tx: 0, ty: 0, fit: 1, tool: canEdit ? 'pen' : 'pan', color: '#ff3b30', size: 1,
      ptrs: new Map(), drafts: new Map(), cursors: new Map(), lastSend: 0, lastCur: 0, editing: null, space: false, sideOpen: !matchMedia('(max-width: 760px)').matches };

    const TOOLS = [
      ['pan', '✋', 'ann.tPan', 'V'], ['pen', '✏️', 'ann.tPen', 'P'], ['hl', '🖍️', 'ann.tHl', 'H'], ['line', '➖', 'ann.tLine', 'L'],
      ['arrow', '↗️', 'ann.tArrow', 'A'], ['rect', '▭', 'ann.tRect', 'R'], ['ellipse', '◯', 'ann.tEllipse', 'O'],
      ['text', '🔤', 'ann.tText', 'T'], ['pin', '📍', 'ann.tPin', 'C'], ['laser', '🔴', 'ann.tLaser', 'X'], ['eraser', '🧽', 'ann.tEraser', 'E'],
    ].filter(([k]) => canEdit || k === 'pan' || k === 'laser');

    const img = h('img', { src: m.file.url, alt: m.file.name, draggable: 'false' });
    const shapesSvg = sv('svg', { class: 'an-shapes' });
    const liveSvg = sv('svg', { class: 'an-live' });
    const cursorLayer = h('div', { class: 'an-cursors' });
    const world = h('div', { class: 'an-world' }, img, shapesSvg, liveSvg, cursorLayer);
    const view = h('div', { class: `an-view tool-${E.tool}` }, world, h('div', { class: 'an-loading' }, t('ann.loading')));
    const toolBtns = TOOLS.map(([k, ic, key, kb]) => h('button', { class: `an-tool${k === E.tool ? ' on' : ''}`, 'data-tool': k, title: `${t(key)} (${kb})`, onclick: () => setTool(k) }, h('span', { class: 'e' }, ic), h('small', {}, t(key))));
    const colorBtns = COLORS.map((c) => h('button', { class: `an-color${c === E.color ? ' on' : ''}`, style: `--c:${c}`, title: c, onclick: () => { E.color = c; colorBtns.forEach((b) => b.classList.toggle('on', b.title === c)); } }));
    const sizeBtns = SIZES.map((sz, i) => h('button', { class: `an-size${i === E.size ? ' on' : ''}`, title: t('ann.size'), onclick: () => { E.size = i; sizeBtns.forEach((b, j) => b.classList.toggle('on', j === i)); } }, h('i', { style: `width:${sz + 3}px;height:${sz + 3}px` })));
    const zoomLbl = h('span', { class: 'an-zl' }, '100%');
    const viewersEl = h('div', { class: 'an-viewers' });
    const sideList = h('div', { class: 'an-list' });
    const sideCount = h('span', { class: 'pill' }, '0');
    const side = h('aside', { class: `an-side${E.sideOpen ? '' : ' closed'}` },
      h('div', { class: 'an-side-head' }, h('b', {}, t('ann.notes')), sideCount, h('button', { class: 'icon-btn sm', html: icon('x'), onclick: () => toggleSide(false) })),
      h('p', { class: 'hint' }, t(canEdit ? 'ann.notesHint' : 'ann.readOnly')), sideList);

    root.replaceChildren(
      h('div', { class: 'an-head glass' },
        h('div', { class: 'an-title' }, h('b', {}, t('ann.title')), h('small', {}, `${m.name} · ${m.file.name}`)),
        viewersEl,
        h('div', { class: 'an-actions' },
          h('button', { class: 'btn sm', onclick: () => toggleSide() }, '💬 ', t('ann.notes'), ' ', sideCount.cloneNode(true)),
          h('button', { class: 'btn sm hide-xs', onclick: download }, h('span', { html: icon('download') }), t('ann.download')),
          h('button', { class: 'btn sm accent', onclick: sendToChat }, h('span', { html: icon('send') }), h('span', { class: 'hide-xs' }, t('ann.send'))),
          h('button', { class: 'icon-btn', title: t('common.close'), html: icon('x'), onclick: close }))),
      h('div', { class: 'an-body' },
        h('div', { class: 'an-tools glass' },
          ...toolBtns, h('hr'),
          ...(canEdit ? [h('div', { class: 'an-colors' }, ...colorBtns), h('div', { class: 'an-sizes' }, ...sizeBtns), h('hr'),
            h('button', { class: 'an-tool', title: `${t('ann.undo')} (Ctrl+Z)`, onclick: undo }, h('span', { class: 'e' }, '↩️'), h('small', {}, t('ann.undo')))] : []),
          ctx.canClear(m) ? h('button', { class: 'an-tool bad', title: t('ann.clear'), onclick: clearAll }, h('span', { class: 'e' }, '🗑️'), h('small', {}, t('ann.clear'))) : ''),
        view, side),
      h('div', { class: 'an-zoom glass' },
        h('button', { title: t('ann.zoomOut'), onclick: () => zoomBy(1 / 1.25) }, '−'), zoomLbl,
        h('button', { title: t('ann.zoomIn'), onclick: () => zoomBy(1.25) }, '+'),
        h('button', { title: t('ann.fit'), onclick: fitView }, '⤢'),
        h('button', { title: '100%', onclick: () => zoomTo(1) }, '1:1')));
    root.classList.remove('hidden');
    document.body.classList.add('annot-open');
    Object.assign(E, { root, img, world, view, shapesSvg, liveSvg, cursorLayer, zoomLbl, viewersEl, sideList, sideCount, side, toolBtns });

    img.onload = () => {
      E.W = img.naturalWidth; E.H = img.naturalHeight;
      for (const el of [shapesSvg, liveSvg]) { el.setAttribute('viewBox', `0 0 ${E.W} ${E.H}`); el.setAttribute('width', E.W); el.setAttribute('height', E.H); }
      world.style.width = `${E.W}px`; world.style.height = `${E.H}px`;
      view.querySelector('.an-loading')?.remove();
      fitView(); renderShapes();
    };
    socket.emit('ann-open', { msgId: m.id }, (r) => { if (r?.error) { ctx.toast(t('ann.unavailable')); close(); } });

    // ---------- tương tác ----------
    view.addEventListener('pointerdown', onDown);
    view.addEventListener('pointermove', onMove);
    view.addEventListener('pointerup', onUp);
    view.addEventListener('pointercancel', onUp);
    view.addEventListener('pointerleave', () => sendLive('cursor', { x: -1e4, y: -1e4 }, true));
    view.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018))); }, { passive: false });
    E.onKey = (e) => {
      if (E.editing) return;
      if (e.key === 'Escape') return close();
      if (e.target.closest?.('input,textarea')) return;
      if (e.key === ' ') { E.space = true; view.classList.add('tool-pan'); e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
      if (e.key === '+' || e.key === '=') return zoomBy(1.25);
      if (e.key === '-') return zoomBy(1 / 1.25);
      if (e.key === '0') return fitView();
      const tl = TOOLS.find((x) => x[3].toLowerCase() === e.key.toLowerCase());
      if (tl && !e.ctrlKey && !e.metaKey) setTool(tl[0]);
    };
    E.onKeyUp = (e) => { if (e.key === ' ') { E.space = false; view.classList.toggle('tool-pan', E.tool === 'pan'); } };
    E.onResize = () => fitView();
    addEventListener('keydown', E.onKey);
    addEventListener('keyup', E.onKeyUp);
    addEventListener('resize', E.onResize);

    function setTool(k) {
      E.tool = k;
      toolBtns.forEach((b) => b.classList.toggle('on', b.dataset.tool === k));
      view.className = `an-view tool-${k}`;
    }
    function toggleSide(on) { E.sideOpen = on ?? !E.sideOpen; side.classList.toggle('closed', !E.sideOpen); }
    const px = () => SIZES[E.size] / E.scale; // độ dày nét theo pixel ảnh, nhìn trên màn hình luôn bằng nhau
    function toWorld(e) {
      const r = view.getBoundingClientRect();
      return { x: (e.clientX - r.left - E.tx) / E.scale, y: (e.clientY - r.top - E.ty) / E.scale };
    }
    function applyT() {
      world.style.transform = `translate(${E.tx}px, ${E.ty}px) scale(${E.scale})`;
      world.style.setProperty('--inv', 1 / E.scale);
      zoomLbl.textContent = `${Math.round(E.scale * 100)}%`;
    }
    function fitView() {
      if (!E.W) return;
      const r = view.getBoundingClientRect();
      E.fit = Math.min(r.width / E.W, r.height / E.H) * 0.94;
      E.scale = E.fit; E.tx = (r.width - E.W * E.scale) / 2; E.ty = (r.height - E.H * E.scale) / 2;
      applyT();
    }
    function zoomAt(cx, cy, f) {
      const r = view.getBoundingClientRect();
      const ns = Math.min(10, Math.max(E.fit * 0.4, E.scale * f));
      const k = ns / E.scale;
      E.tx = cx - r.left - (cx - r.left - E.tx) * k; E.ty = cy - r.top - (cy - r.top - E.ty) * k; E.scale = ns;
      applyT();
    }
    function zoomBy(f) { const r = view.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); }
    function zoomTo(s) { zoomBy(s / E.scale); }

    function onDown(e) {
      if (!E.W || E.editing) return;
      view.setPointerCapture(e.pointerId);
      E.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (E.ptrs.size === 2) { // 2 ngón: kéo & phóng to
        cancelDraw();
        const [a, b] = [...E.ptrs.values()];
        E.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        return;
      }
      const p = toWorld(e);
      const tool = E.space || e.button === 1 ? 'pan' : E.tool;
      if (tool === 'pan') { E.pan = { x: e.clientX, y: e.clientY, tx: E.tx, ty: E.ty }; view.classList.add('grabbing'); return; }
      if (tool === 'eraser') { erase(e); E.erasing = true; return; }
      if (tool === 'text' || tool === 'pin') { e.preventDefault(); return askText(tool, p, e); }
      if (tool === 'laser') { E.laser = true; laserDot(p, ctx.S.me?.color || '#ff3b30'); sendLive('laser', p, true); return; }
      E.draw = { tool, color: E.color, w: px() * (tool === 'hl' ? 4 : 1), pts: [r1(p.x), r1(p.y), r1(p.x), r1(p.y)] };
      drawDraft('me', E.draw);
    }
    function onMove(e) {
      if (!E.W) return;
      if (E.ptrs.has(e.pointerId)) E.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (E.pinch && E.ptrs.size === 2) {
        const [a, b] = [...E.ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        E.tx += mx - E.pinch.mx; E.ty += my - E.pinch.my;
        zoomAt(mx, my, d / E.pinch.d);
        E.pinch = { d, mx, my };
        return;
      }
      const p = toWorld(e);
      if (E.pan) { E.tx = E.pan.tx + e.clientX - E.pan.x; E.ty = E.pan.ty + e.clientY - E.pan.y; applyT(); return; }
      if (E.erasing) { erase(e); return; }
      if (E.laser) { laserDot(p, ctx.S.me?.color || '#ff3b30'); sendLive('laser', p); return; }
      if (E.draw) {
        const d = E.draw;
        if (d.tool === 'pen' || d.tool === 'hl') {
          const lx = d.pts[d.pts.length - 2], ly = d.pts[d.pts.length - 1];
          if (Math.hypot(p.x - lx, p.y - ly) * E.scale < 2) return;
          d.pts.push(r1(p.x), r1(p.y));
        } else {
          let x = p.x, y = p.y;
          if (e.shiftKey && (d.tool === 'line' || d.tool === 'arrow')) { if (Math.abs(x - d.pts[0]) > Math.abs(y - d.pts[1])) y = d.pts[1]; else x = d.pts[0]; }
          if (e.shiftKey && (d.tool === 'rect' || d.tool === 'ellipse')) { const s = Math.max(Math.abs(x - d.pts[0]), Math.abs(y - d.pts[1])); x = d.pts[0] + Math.sign(x - d.pts[0]) * s; y = d.pts[1] + Math.sign(y - d.pts[1]) * s; }
          d.pts[2] = r1(x); d.pts[3] = r1(y);
        }
        drawDraft('me', d);
        sendLive('draft', d);
        return;
      }
      sendLive('cursor', p);
    }
    function onUp(e) {
      E.ptrs.delete(e.pointerId);
      if (E.pinch) { if (E.ptrs.size < 2) E.pinch = null; return; }
      if (E.pan) { E.pan = null; view.classList.remove('grabbing'); return; }
      E.erasing = false;
      if (E.laser) { E.laser = false; return; }
      const d = E.draw; E.draw = null;
      if (!d) return;
      const big = d.tool === 'pen' || d.tool === 'hl' || Math.hypot(d.pts[2] - d.pts[0], d.pts[3] - d.pts[1]) * E.scale > 6;
      if (!big) { clearDraft('me'); sendLive('end', {}, true); return; }
      if (d.tool === 'pen' || d.tool === 'hl') d.pts = simplify(d.pts, 0.6 / E.scale);
      commit(d);
    }
    function cancelDraw() { if (E.draw) { E.draw = null; clearDraft('me'); sendLive('end', {}, true); } }
    function commit(shape) {
      socket.emit('ann-add', { msgId: m.id, shape }, (r) => {
        clearDraft('me'); sendLive('end', {}, true);
        if (r?.error) ctx.toast(t(r.error === 'noAnnotate' ? 'ann.noPermission' : 'ann.failed'));
      });
    }
    function askText(tool, p, e) {
      const r = view.getBoundingClientRect();
      const inp = h('input', { class: `an-input ${tool}`, maxlength: 500, placeholder: t(tool === 'pin' ? 'ann.pinPh' : 'ann.textPh'),
        style: `left:${Math.min(e.clientX - r.left, r.width - 260)}px;top:${Math.min(e.clientY - r.top, r.height - 50)}px;--c:${E.color}` });
      view.append(inp);
      E.editing = inp;
      setTimeout(() => inp.focus(), 0);
      const done = (ok) => {
        if (E.editing !== inp) return;
        E.editing = null; inp.remove();
        const text = inp.value.trim();
        if (!ok || !text) return;
        commit({ tool, color: E.color, w: tool === 'pin' ? 15 / E.scale : (18 + E.size * 8) / E.scale, pts: [r1(p.x), r1(p.y)], text });
        if (tool === 'pin') toggleSide(true);
      };
      inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter') done(true); if (ev.key === 'Escape') done(false); });
      inp.addEventListener('blur', () => done(true));
    }
    function erase(e) {
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-id]');
      if (!el || !shapesSvg.contains(el)) return;
      const s = ctx.shapes(m.id).find((x) => x.id === el.dataset.id);
      if (!s || s._del) return;
      if (s.uid !== S.me.uid && !ctx.isMod() && m.uid !== S.me.uid) { ctx.toast(t('ann.onlyOwn')); return; }
      s._del = true;
      socket.emit('ann-del', { msgId: m.id, id: s.id });
    }
    function undo() {
      const mine = ctx.shapes(m.id).filter((s) => s.uid === S.me.uid && !s._del).sort((a, b) => a.ts - b.ts);
      const last = mine[mine.length - 1];
      if (!last) return ctx.toast(t('ann.nothingUndo'));
      last._del = true;
      socket.emit('ann-del', { msgId: m.id, id: last.id });
    }
    function clearAll() { if (confirm(t('ann.confirmClear'))) socket.emit('ann-clear', { msgId: m.id }); }
    function sendLive(kind, data, force) {
      const now = performance.now();
      const gap = kind === 'cursor' ? 60 : kind === 'laser' ? 30 : 50;
      if (!force && now - (kind === 'cursor' ? E.lastCur : E.lastSend) < gap) return;
      if (kind === 'cursor') E.lastCur = now; else E.lastSend = now;
      socket.emit('ann-live', { msgId: m.id, kind, data: kind === 'draft' ? { tool: data.tool, color: data.color, w: data.w, pts: data.pts } : data });
    }

    // ---------- vẽ ----------
    function drawDraft(key, d) {
      clearDraft(key);
      const el = shapeEl({ ...d, id: `draft-${key}` }, () => '');
      el.classList.add('draft');
      liveSvg.append(el); E.drafts.set(key, el);
    }
    function clearDraft(key) { E.drafts.get(key)?.remove(); E.drafts.delete(key); }
    function laserDot(p, color) {
      const c = sv('circle', { cx: p.x, cy: p.y, r: 7 / E.scale, fill: color, class: 'laser' });
      c.style.filter = `drop-shadow(0 0 ${6 / E.scale}px ${color})`;
      liveSvg.append(c); setTimeout(() => c.remove(), 900);
    }
    E.renderShapes = renderShapes;
    function renderShapes() {
      if (!E || !E.W) return;
      const list = ctx.shapes(m.id).filter((s) => !s._del);
      shapesSvg.replaceChildren(...list.map((s) => shapeEl(s, ctx.annText)));
      // danh sách bình luận / chữ (đã dịch sang ngôn ngữ của từng người)
      const notes = list.filter((s) => s.tool === 'pin' || s.tool === 'text').sort((a, b) => a.ts - b.ts);
      E.root.querySelectorAll('.an-head .pill').forEach((x) => { x.textContent = notes.length; });
      sideCount.textContent = notes.length;
      sideList.replaceChildren(...(notes.length ? notes.map((s) => {
        const tx = ctx.annText(s);
        const canDel = s.uid === S.me.uid || ctx.isMod() || m.uid === S.me.uid;
        return h('div', { class: 'an-note', onclick: () => focusOn(s) },
          h('span', { class: 'n', style: `background:${s.color}` }, s.tool === 'pin' ? s.n : 'T'),
          h('div', { class: 'b' },
            h('div', { class: 'who' }, h('b', {}, s.uid === S.me.uid ? t('people.you') : s.name), h('small', {}, new Date(s.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))),
            h('div', { class: 'tx' }, tx),
            tx !== s.text ? h('div', { class: 'or' }, `${s.lang?.toUpperCase()} · ${s.text}`) : ''),
          canDel ? h('button', { class: 'icon-btn sm', title: t('chat.delete'), html: icon('trash'), onclick: (ev) => { ev.stopPropagation(); socket.emit('ann-del', { msgId: m.id, id: s.id }); } }) : '');
      }) : [h('div', { class: 'empty-mini' }, t('ann.noNotes'))]));
    }
    function focusOn(s) {
      const r = view.getBoundingClientRect();
      const x = s.pts[0], y = s.pts[1];
      if (E.scale < E.fit * 1.6) E.scale = Math.min(10, E.fit * 2);
      E.tx = r.width / 2 - x * E.scale; E.ty = r.height / 2 - y * E.scale; applyT();
      const el = shapesSvg.querySelector(`[data-id="${s.id}"]`);
      el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1200);
      if (matchMedia('(max-width: 760px)').matches) toggleSide(false);
    }
    E.live = (d) => {
      if (d.kind === 'draft') { drawDraft(d.from, d.data); moveCursor(d, d.data.pts.slice(-2)); }
      else if (d.kind === 'end') clearDraft(d.from);
      else if (d.kind === 'laser') { laserDot(d.data, d.color); moveCursor(d, [d.data.x, d.data.y]); }
      else if (d.kind === 'cursor') moveCursor(d, [d.data.x, d.data.y]);
    };
    function moveCursor(d, [x, y]) {
      let c = E.cursors.get(d.from);
      if (!c) { c = h('div', { class: 'an-cur', style: `--c:${d.color}` }, h('i'), h('span', {}, d.name)); cursorLayer.append(c); E.cursors.set(d.from, c); }
      c.style.left = `${x}px`; c.style.top = `${y}px`;
      c.classList.toggle('gone', x < -9000);
      clearTimeout(c._t); c._t = setTimeout(() => c.classList.add('gone'), 8000);
    }
    E.viewers = (list) => {
      viewersEl.replaceChildren(...list.map((u) => { const a = ctx.avatar(u, 'sm'); a.title = u.name; return a; }),
        list.length > 1 ? h('small', {}, t('ann.viewing', { n: list.length })) : '');
      for (const [id, c] of E.cursors) if (!list.some((u) => u.id === id)) { c.remove(); E.cursors.delete(id); }
    };

    // ---------- xuất ảnh đã chú thích ----------
    async function compose() {
      const c = document.createElement('canvas'); c.width = E.W; c.height = E.H;
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      const out = svg(ctx.shapes(m.id).filter((s) => !s._del), E.W, E.H, ctx.annText);
      out.setAttribute('xmlns', NS); out.setAttribute('width', E.W); out.setAttribute('height', E.H);
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(out)], { type: 'image/svg+xml' }));
      await new Promise((res) => { const im = new Image(); im.onload = () => { g.drawImage(im, 0, 0); res(); }; im.onerror = res; im.src = url; });
      URL.revokeObjectURL(url);
      return new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9));
    }
    const outName = () => `${m.file.name.replace(/\.\w+$/, '')}-annotated.jpg`;
    async function download() {
      const b = await compose(); if (!b) return;
      const a = h('a', { href: URL.createObjectURL(b), download: outName() }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    async function sendToChat() {
      const b = await compose(); if (!b) return;
      ctx.sendImage(new File([b], outName(), { type: 'image/jpeg' }), '');
      ctx.toast(t('ann.sent'));
    }
  }

  const r1 = (v) => Math.round(v * 10) / 10;
  // giảm số điểm của nét vẽ tay (Ramer–Douglas–Peucker) -> gửi nhẹ, vẫn mượt
  function simplify(pts, eps) {
    const P = []; for (let i = 0; i < pts.length; i += 2) P.push([pts[i], pts[i + 1]]);
    if (P.length < 3) return pts;
    const keep = new Uint8Array(P.length); keep[0] = keep[P.length - 1] = 1;
    const st = [[0, P.length - 1]];
    while (st.length) {
      const [a, b] = st.pop(); let md = 0, mi = -1;
      const [x1, y1] = P[a], [x2, y2] = P[b]; const L = Math.hypot(x2 - x1, y2 - y1) || 1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs((x2 - x1) * (y1 - P[i][1]) - (x1 - P[i][0]) * (y2 - y1)) / L; if (d > md) { md = d; mi = i; } }
      if (md > eps && mi > 0) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
    }
    const out = []; P.forEach((p, i) => { if (keep[i]) out.push(p[0], p[1]); });
    return out;
  }

  function close() {
    if (!E) return;
    E.ctx.socket.emit('ann-close', { msgId: E.m.id });
    removeEventListener('keydown', E.onKey);
    removeEventListener('keyup', E.onKeyUp);
    removeEventListener('resize', E.onResize);
    E.root.classList.add('hidden'); E.root.replaceChildren();
    document.body.classList.remove('annot-open');
    E = null;
  }
  function event(type, msgId, payload) {
    if (!E || E.m.id !== msgId) return;
    if (type === 'added' || type === 'deleted' || type === 'tr') E.renderShapes();
    if (type === 'cleared') { E.renderShapes(); if (payload && payload !== E.ctx.S.me?.name) E.ctx.toast(E.ctx.t('ann.clearedBy', { by: payload })); }
    if (type === 'live') E.live(payload);
    if (type === 'viewers') E.viewers(payload);
  }
  window.PMAnn = { svg, open, close, event, current: () => E?.m.id || null };
})();
