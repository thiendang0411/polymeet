/* PolyMeet — Bảng trắng: cùng xem & góp ý trực tiếp trên ảnh và PDF (nhiều trang), realtime cho cả phòng.
   - Bút, dạ quang, gạch dưới, mũi tên, khung, khoanh, chữ, laser, tẩy, hoàn tác, phóng to/kéo
   - Góp ý: 📍 bình luận tại 1 điểm, ▢ góp ý cho 1 vùng, ✎ đề xuất sửa (gạch vùng cũ + nội dung thay thế)
     → hiện thành thẻ ghi chú bên lề, nối bằng đường dẫn tới đúng chỗ; trả lời, đánh dấu đã xử lý, chấp nhận/từ chối
     → mọi ghi chú và trả lời tự dịch sang ngôn ngữ của từng người
   - Dẫn dắt: một người dẫn, cả phòng tự cuộn/phóng theo
   - In / lưu PDF có chú thích kèm bảng tổng hợp góp ý; gửi tóm tắt góp ý vào chat */
(() => {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const sv = (tag, attrs = {}) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) if (v != null) e.setAttribute(k, v); return e; };
  const pairs = (p) => { const out = []; for (let i = 0; i + 1 < p.length; i += 2) out.push(`${p[i]},${p[i + 1]}`); return out.join(' '); };
  // biểu tượng công cụ: nét mảnh, cùng một kiểu
  const GL = {
    pan: '<path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>',
    pen: '<path d="m4 20 1-4L16.5 4.500a2.100 2.100 0 0 1 3 3L8 19z"/>', hl: '<path d="m9 14 6-9 5 3.500-6 9zM9 14l-2 4h6l1-.500M4 21h16"/>', line: '<path d="M5 19 19 5"/>',
    arrow: '<path d="M6 18 18 6M9 6h9v9"/>', rect: '<rect x="4" y="6" width="16" height="12" rx="1.500"/>', ellipse: '<ellipse cx="12" cy="12" rx="8.500" ry="6.500"/>', text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
    pin: '<path d="M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.300"/>', area: '<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3M9 12h6"/>', fix: '<path d="M4 12h9M4 7h16M4 17h6M14 19l5.500-5.500 2 2L16 21h-2z"/>',
    laser: '<circle cx="12" cy="12" r="2.600" fill="currentColor"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.600 5.600l2.100 2.100M16.300 16.300l2.100 2.100M18.400 5.600l-2.100 2.100M7.700 16.300l-2.100 2.100"/>', eraser: '<path d="m8 20-4.500-4.500a1.500 1.500 0 0 1 0-2.100L13 4l7 7-9 9zM8.500 8.500l7 7M8 20h12"/>',
    undo: '<path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>', clear: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    margin: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16M17.500 9h1M17.500 13h1"/>', ai: '<path d="M11 4l1.800 5.200L18 11l-5.200 1.800L11 18l-1.800-5.200L4 11l5.200-1.800zM18.500 16v4M16.500 18h4"/>', revise: '<path d="M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h4"/>', present: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 21l4-5 4 5"/>', notes: '<path d="M21 14a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/>',
  };
  const gl = (n) => `<svg viewBox="0 0 24 24" width="1.25em" height="1.25em" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GL[n]}</svg>`;
  const COLORS = ['#ff3b30', '#ff9f0a', '#ffd60a', '#34c759', '#0a84ff', '#af52de', '#1d1d1f', '#ffffff'];
  const SIZES = [3, 6, 12];
  const NOTE_TOOLS = new Set(['pin', 'area', 'fix']);
  const PDF_W = 1200, GAP = 44, MAX_PAGES = 300;
  const isPdf = (f) => /pdf/.test(f?.mime || '') || /\.pdf$/i.test(f?.name || '');
  const canOpen = (f) => !!f && (/^image\//.test(f.mime || '') || isPdf(f));
  const darkText = (c) => c === '#ffffff' || c === '#ffd60a';
  const wrapLines = (txt, n = 28) => {
    const out = []; let line = '';
    for (const w of String(txt).split(/\s+/)) { if ((line + ' ' + w).trim().length > n && line) { out.push(line); line = w; } else line = (line + ' ' + w).trim(); }
    if (line) out.push(line);
    return out.slice(0, 6);
  };
  const rectOf = (p) => ({ x: Math.min(p[0], p[2]), y: Math.min(p[1], p[3]), w: Math.abs(p[2] - p[0]), h: Math.abs(p[3] - p[1]) });
  // điểm neo của ghi chú (nơi đường dẫn bắt đầu)
  const anchorOf = (s) => (s.tool === 'pin' ? { x: s.pts[0], y: s.pts[1] } : (() => { const r = rectOf(s.pts); return { x: r.x + r.w, y: r.y }; })());

  let pdfLib = null;
  async function loadPdfLib() {
    if (!pdfLib) {
      // bản tương thích của pdf.js: bản thường cần hàm mới mà Safari trên iPad/iPhone chưa có
      await import('/pdf-compat.mjs');
      pdfLib = await import('/vendor/pdfjs-legacy/pdf.min.mjs');
      pdfLib.GlobalWorkerOptions.workerSrc = '/pdf-worker.mjs';
    }
    return pdfLib;
  }
  const openPdf = async (url) => (await loadPdfLib()).getDocument({
    url, cMapUrl: '/vendor/pdfjs/cmaps/', cMapPacked: true, standardFontDataUrl: '/vendor/pdfjs/fonts/', wasmUrl: '/vendor/pdfjs/wasm/',
  }).promise;

  /** Vẽ 1 hình thành phần tử SVG (toạ độ thế giới) */
  function shapeEl(s, textFor) {
    const p = s.pts || [];
    const done = s.resolved ? ' done' : '';
    const base = { 'data-id': s.id, class: `shp${done}`, stroke: s.color, 'stroke-width': s.w, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    const badge = (g, x, y, r, label, square) => {
      g.append(square
        ? sv('rect', { 'data-id': s.id, x: x - r, y: y - r, width: r * 2, height: r * 2, rx: r * 0.45, fill: s.color, stroke: '#fff', 'stroke-width': r / 4 })
        : sv('circle', { 'data-id': s.id, cx: x, cy: y, r, fill: s.color, stroke: '#fff', 'stroke-width': r / 4 }));
      const n = sv('text', { 'data-id': s.id, x, y, 'text-anchor': 'middle', 'dominant-baseline': 'central', fill: darkText(s.color) ? '#1d1d1f' : '#fff', 'font-size': r * 1.1, 'font-weight': 800, 'font-family': 'Arial, sans-serif' });
      n.textContent = label; g.append(n);
    };
    switch (s.tool) {
      case 'pen': return sv('polyline', { ...base, points: pairs(p) });
      case 'hl': return sv('polyline', { ...base, points: pairs(p), 'stroke-opacity': 0.38, 'stroke-linecap': 'square', class: `shp hl${done}` });
      case 'line': return sv('line', { ...base, x1: p[0], y1: p[1], x2: p[2], y2: p[3] });
      case 'arrow': {
        const g = sv('g', { 'data-id': s.id, class: `shp${done}` });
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
        const t = sv('text', { 'data-id': s.id, class: `shp txt${done}`, x: p[0], y: p[1], fill: s.color, 'font-size': fs, 'font-weight': 700,
          'font-family': 'Be Vietnam Pro, Arial, sans-serif', stroke: s.color === '#ffffff' ? '#1d1d1f' : '#ffffff', 'stroke-width': fs / 6, 'paint-order': 'stroke', 'dominant-baseline': 'hanging' });
        wrapLines(textFor(s)).forEach((ln, i) => { const ts = sv('tspan', { x: p[0], dy: i ? fs * 1.2 : 0 }); ts.textContent = ln; t.append(ts); });
        return t;
      }
      case 'pin': {
        const g = sv('g', { 'data-id': s.id, class: `shp pin${done}` });
        badge(g, p[0], p[1], s.w, s.n || '•');
        const tt = sv('title'); tt.textContent = `${s.name}: ${textFor(s)}`; g.append(tt);
        return g;
      }
      case 'area':
      case 'fix': {
        if (p.length < 4) return sv('g');
        const r = rectOf(p), fix = s.tool === 'fix';
        const g = sv('g', { 'data-id': s.id, class: `shp ${s.tool}${done}${fix && s.status === 'rejected' ? ' rejected' : ''}` });
        g.append(sv('rect', { 'data-id': s.id, x: r.x, y: r.y, width: r.w, height: r.h, rx: s.w * 2, fill: s.color, 'fill-opacity': fix ? 0.13 : 0.07,
          stroke: s.color, 'stroke-width': s.w, 'stroke-dasharray': fix ? null : `${s.w * 4} ${s.w * 3}` }));
        if (fix) g.append(sv('line', { 'data-id': s.id, x1: r.x, y1: r.y + r.h / 2, x2: r.x + r.w, y2: r.y + r.h / 2, stroke: s.color, 'stroke-width': Math.max(s.w * 1.1, 1), 'stroke-opacity': 0.8 }));
        badge(g, r.x + r.w, r.y, s.w * 5, s.n || '•', fix);
        const tt = sv('title'); tt.textContent = `${s.name}: ${textFor(s)}`; g.append(tt);
        return g;
      }
      default: return sv('g');
    }
  }
  /** SVG của các hình, có thể cắt theo 1 trang (y0..y0+H) */
  function svg(shapes, W, H, textFor, y0 = 0) {
    const el = sv('svg', { viewBox: `0 ${y0} ${W} ${H}`, preserveAspectRatio: 'none' });
    for (const s of shapes) el.append(shapeEl(s, textFor));
    return el;
  }

  // ================= Bảng trắng =================
  let E = null; // phiên đang mở

  function open(ctx, m) {
    if (E && E.m.id === m.id && E.mini) return E.setMini(false);
    if (E) close();
    if (!canOpen(m.file)) return ctx.toast(ctx.t('ann.unsupported'));
    const { t, h, icon, socket } = ctx;
    const S = ctx.S;
    const root = document.getElementById('annot');
    const canEdit = ctx.canEdit(m);
    const pdf = isPdf(m.file);
    const narrow = () => matchMedia('(max-width: 760px)').matches;
    E = { ctx, m, pdf, W: 0, H: 0, pages: [], scale: 1, tx: 0, ty: 0, fit: 1, tool: canEdit ? 'pen' : 'pan', color: '#ff3b30', size: 1,
      ptrs: new Map(), drafts: new Map(), cursors: new Map(), lastSend: 0, lastCur: 0, lastView: 0, editing: null, space: false,
      sideOpen: false, margin: !narrow(), filter: 'all', expanded: new Set(), hot: null,
      presenting: false, presenter: null, following: false, cards: new Map(), listCards: new Map() };

    const TOOLS = [
      ['pan', '✋', 'ann.tPan', 'V'], ['pen', '✏️', 'ann.tPen', 'P'], ['hl', '🖍️', 'ann.tHl', 'H'], ['line', '➖', 'ann.tLine', 'L'],
      ['arrow', '↗️', 'ann.tArrow', 'A'], ['rect', '▭', 'ann.tRect', 'R'], ['ellipse', '◯', 'ann.tEllipse', 'O'], ['text', '🔤', 'ann.tText', 'T'],
      ['pin', '📍', 'ann.tPin', 'C'], ['area', '🔲', 'ann.tArea', 'G'], ['fix', '✎', 'ann.tFix', 'S'],
      ['laser', '🔴', 'ann.tLaser', 'X'], ['eraser', '🧽', 'ann.tEraser', 'E'],
    ].filter(([k]) => canEdit || k === 'pan' || k === 'laser');

    const pagesLayer = h('div', { class: 'an-pages' });
    const shapesSvg = sv('svg', { class: 'an-shapes' });
    const liveSvg = sv('svg', { class: 'an-live' });
    const cursorLayer = h('div', { class: 'an-cursors' });
    const world = h('div', { class: 'an-world' }, pagesLayer, shapesSvg, liveSvg, cursorLayer);
    const linesSvg = sv('svg', { class: 'an-lines' });
    const cardsLayer = h('div', { class: 'an-cards' });
    const loading = h('div', { class: 'an-loading' }, h('span', { class: 'spin' }), h('span', {}, t('ann.loading')));
    const followBar = h('div', { class: 'an-follow glass hidden' });
    const view = h('div', { class: `an-view tool-${E.tool}${pdf ? ' doc' : ''}` }, world, linesSvg, cardsLayer, followBar, loading);
    const toolBtns = TOOLS.map(([k, ic, key, kb]) => h('button', { class: `an-tool${k === E.tool ? ' on' : ''}${NOTE_TOOLS.has(k) ? ' note' : ''}`, 'data-tool': k, title: `${t(key)} (${kb})`, onclick: () => setTool(k) }, h('span', { class: 'e', html: gl(k) }), h('small', {}, t(key))));
    const colorBtns = COLORS.map((c) => h('button', { class: `an-color${c === E.color ? ' on' : ''}`, style: `--c:${c}`, title: c, onclick: () => { E.color = c; colorBtns.forEach((b) => b.classList.toggle('on', b.title === c)); } }));
    const sizeBtns = SIZES.map((sz, i) => h('button', { class: `an-size${i === E.size ? ' on' : ''}`, title: t('ann.size'), onclick: () => { E.size = i; sizeBtns.forEach((b, j) => b.classList.toggle('on', j === i)); } }, h('i', { style: `width:${sz + 3}px;height:${sz + 3}px` })));
    const zoomLbl = h('span', { class: 'an-zl' }, '100%');
    const pageLbl = h('span', { class: 'an-pl' }, '');
    const viewersEl = h('div', { class: 'an-viewers' });
    const sideList = h('div', { class: 'an-list' });
    const countEls = [h('span', { class: 'pill' }, '0'), h('span', { class: 'pill' }, '0')];
    const filterBtns = ['all', 'open', 'done'].map((k) => h('button', { class: k === E.filter ? 'on' : '', onclick: () => { E.filter = k; filterBtns.forEach((b, i) => b.classList.toggle('on', ['all', 'open', 'done'][i] === k)); renderShapes(); } },
      t(k === 'all' ? 'ann.fAll' : k === 'open' ? 'ann.fOpen' : 'ann.fDone')));
    const side = h('aside', { class: 'an-side glass closed' },
      h('div', { class: 'an-side-head' }, h('b', {}, t('ann.notes')), countEls[1], h('button', { class: 'icon-btn sm', html: icon('x'), onclick: () => toggleSide(false) })),
      h('div', { class: 'an-filter' }, ...filterBtns),
      h('p', { class: 'hint' }, t(canEdit ? 'ann.notesHint' : 'ann.readOnly')), sideList);
    const marginBtn = h('button', { class: `btn sm hide-xs${E.margin ? ' on' : ''}`, title: t('ann.marginHint'), onclick: () => { E.margin = !E.margin; marginBtn.classList.toggle('on', E.margin); layoutCards(); } }, h('span', { html: gl('margin') }), h('span', { class: 'lbl' }, t('ann.margin')));
    const aiBtn = pdf && canEdit ? h('button', { class: 'btn sm ai', title: t('ann.aiHint'), onclick: () => aiReview() }, h('span', { html: gl('ai') }), h('span', { class: 'hide-xs' }, t('ann.ai'))) : '';
    const reviseBtn = pdf && ctx.canClear(m) ? h('button', { class: 'btn sm hide-xs', title: t('ann.reviseHint'), onclick: () => revise() }, h('span', { html: gl('revise') }), h('span', { class: 'lbl' }, t('ann.revise'))) : '';
    const aiBar = h('div', { class: 'an-aibar glass hidden' }, h('span', { class: 'spin' }), h('span', {}, ''));
    // khung chat nhóm bên phải để vừa thảo luận vừa sửa (máy tính; bật/tắt, kéo mép để chỉnh độ rộng)
    const chatOn = () => (localStorage.getItem('pm.wb-chat') ?? (innerWidth < 1000 ? '0' : '1')) !== '0'; // iPad dọc: mặc định ẩn để đủ chỗ
    const setChat = (on) => { document.body.classList.toggle('wb-chat', on); chatBtn.classList.toggle('on', on); localStorage.setItem('pm.wb-chat', on ? '1' : '0'); setTimeout(() => dispatchEvent(new Event('resize')), 30); };
    const chatBtn = h('button', { class: `btn sm hide-xs${chatOn() ? ' on' : ''}`, title: t('ann.chatHint'), onclick: () => setChat(!document.body.classList.contains('wb-chat')) }, h('span', { html: icon('chat') }), h('span', { class: 'lbl' }, t('ann.chat')));
    document.body.classList.toggle('wb-chat', chatOn());
    const presentBtn = h('button', { class: 'btn sm', title: t('ann.presentHint'), onclick: () => setPresenting(!E.presenting) }, h('span', { html: gl('present') }), h('span', { class: 'hide-xs' }, t('ann.present')));

    root.replaceChildren(
      h('div', { class: 'an-head glass' },
        h('div', { class: 'an-title' }, h('b', {}, m.file.name), h('small', {}, `${t('ann.title')} · ${m.name}`)),
        viewersEl,
        h('div', { class: 'an-actions' },
          aiBtn, reviseBtn, chatBtn, presentBtn, marginBtn,
          h('button', { class: 'btn sm', onclick: () => toggleSide() }, h('span', { html: gl('notes') }), h('span', { class: 'hide-xs' }, t('ann.notes')), ' ', countEls[0]),
          h('button', { class: 'btn sm hide-xs', title: t(pdf ? 'ann.print' : 'ann.download'), onclick: pdf ? printExport : download }, h('span', { html: icon('download') }), h('span', { class: 'lbl' }, t(pdf ? 'ann.print' : 'ann.download'))),
          h('button', { class: 'btn sm accent', title: t('ann.summaryHint'), onclick: sendSummary }, h('span', { html: icon('send') }), h('span', { class: 'hide-xs' }, t('ann.summary'))),
          h('button', { class: 'icon-btn', title: t('ann.minimize'), html: icon('minus'), onclick: () => setMini(true) }),
          h('button', { class: 'icon-btn', title: t('common.close'), html: icon('x'), onclick: close }))),
      h('div', { class: 'an-mini glass', onclick: (e) => { if (!e.target.closest('.x')) setMini(false); } },
        h('span', { class: 'ic' }, pdf ? 'PDF' : 'IMG'),
        h('div', { class: 'tx' }, h('b', {}, m.file.name), h('small', {}, t('ann.miniHint'))),
        h('button', { class: 'btn sm accent' }, t('ann.restore')),
        h('button', { class: 'icon-btn sm x', title: t('common.close'), html: icon('x'), onclick: close })),
      h('div', { class: 'an-body' },
        h('div', { class: 'an-tools glass' },
          ...toolBtns, h('hr'),
          ...(canEdit ? [h('div', { class: 'an-colors' }, ...colorBtns), h('div', { class: 'an-sizes' }, ...sizeBtns), h('hr'),
            h('button', { class: 'an-tool', title: `${t('ann.undo')} (Ctrl+Z)`, onclick: undo }, h('span', { class: 'e', html: gl('undo') }), h('small', {}, t('ann.undo')))] : []),
          ctx.canClear(m) ? h('button', { class: 'an-tool bad', title: t('ann.clear'), onclick: clearAll }, h('span', { class: 'e', html: gl('clear') }), h('small', {}, t('ann.clear'))) : ''),
        view, side, aiBar),
      h('div', { class: 'an-zoom glass' },
        ...(pdf ? [h('button', { title: t('ann.prevPage'), onclick: () => gotoPage(curPage() - 1) }, '‹'), pageLbl, h('button', { title: t('ann.nextPage'), onclick: () => gotoPage(curPage() + 1) }, '›'), h('i', { class: 'sep' })] : []),
        h('button', { title: t('ann.zoomOut'), onclick: () => zoomBy(1 / 1.25) }, '−'), zoomLbl,
        h('button', { title: t('ann.zoomIn'), onclick: () => zoomBy(1.25) }, '+'),
        h('button', { title: t('ann.fit'), onclick: fitView }, '⤢')));
    root.classList.remove('hidden');
    document.body.classList.add('annot-open');
    Object.assign(E, { aiBar, root, world, view, pagesLayer, shapesSvg, liveSvg, cursorLayer, linesSvg, cardsLayer, zoomLbl, pageLbl, viewersEl, sideList, side, toolBtns, followBar });

    // ---------- nạp nội dung: ảnh hoặc PDF ----------
    const session = E;
    const ready = () => {
      if (E !== session) return;
      E.W = Math.max(...E.pages.map((p) => p.w)); E.H = E.pages.at(-1).y + E.pages.at(-1).h;
      for (const el of [shapesSvg, liveSvg]) { el.setAttribute('viewBox', `0 0 ${E.W} ${E.H}`); el.setAttribute('width', E.W); el.setAttribute('height', E.H); }
      world.style.width = `${E.W}px`; world.style.height = `${E.H}px`;
      loading.remove();
      fitView(); renderShapes();
    };
    if (!pdf) {
      const img = h('img', { src: m.file.url, alt: m.file.name, draggable: 'false' });
      img.onload = () => {
        const w = img.naturalWidth, hh = img.naturalHeight;
        const el = h('div', { class: 'an-page img', style: `left:0;top:0;width:${w}px;height:${hh}px` }, img);
        pagesLayer.append(el);
        E.pages = [{ i: 0, y: 0, w, h: hh, el }]; E.img = img;
        ready();
      };
      img.onerror = () => { ctx.toast(t('ann.unavailable')); close(); };
    } else {
      (async () => {
        try {
          const doc = await openPdf(m.file.url);
          if (E !== session) return doc.destroy();
          E.doc = doc;
          const n = Math.min(doc.numPages, MAX_PAGES);
          let y = 0;
          for (let i = 1; i <= n; i++) {
            const pg = await doc.getPage(i);
            if (E !== session) return;
            const vp = pg.getViewport({ scale: 1 });
            const w = PDF_W, hh = Math.round(PDF_W * vp.height / vp.width);
            const cv = h('canvas');
            const el = h('div', { class: 'an-page', style: `left:0;top:${y}px;width:${w}px;height:${hh}px` }, cv, h('span', { class: 'an-pnum' }, t('ann.page', { n: i })));
            pagesLayer.append(el);
            E.pages.push({ i, y, w, h: hh, el, cv, pg, vw: vp.width, res: 0 });
            y += hh + GAP;
            if (i % 10 === 0) loading.lastChild.textContent = t('ann.loadingPdf', { p: i, n });
          }
          ready();
        } catch (err) {
          console.error(err);
          if (E === session) { ctx.toast(t('ann.pdfFailed')); close(); }
        }
      })();
    }
    socket.emit('ann-open', { msgId: m.id }, (r) => { if (r?.error) { ctx.toast(t('ann.unavailable')); close(); } });

    // ---------- tương tác ----------
    // trình duyệt có thể tự cuộn khung (overflow:hidden) khi focus ô nhập -> giữ nguyên, mình tự quản lý vị trí
    view.addEventListener('scroll', () => { if (view.scrollTop || view.scrollLeft) { view.scrollTop = 0; view.scrollLeft = 0; } });
    view.addEventListener('pointerdown', onDown);
    view.addEventListener('pointermove', onMove);
    view.addEventListener('pointerup', onUp);
    view.addEventListener('pointercancel', (e) => { E.tap = null; cancelDraw(); onUp(e); });
    // màn hình chạm: chặn chuột giả lập sau khi chạm, nếu không ô nhập vừa mở sẽ mất con trỏ và tự đóng
    view.addEventListener('touchend', (e) => { if (E?.editing && !e.target.closest?.('.an-input, .an-card, button')) e.preventDefault(); }, { passive: false });
    view.addEventListener('pointerleave', () => sendLive('cursor', { x: -1e4, y: -1e4 }, true));
    view.addEventListener('wheel', (e) => {
      if (e.target.closest('.an-card, .an-follow')) return;
      e.preventDefault(); userMoved();
      if (pdf && !e.ctrlKey && !e.metaKey) { E.tx -= e.shiftKey ? e.deltaY : e.deltaX; E.ty -= e.shiftKey ? 0 : e.deltaY; clampPan(); applyT(); return; }
      zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
    }, { passive: false });
    // thu nhỏ bảng trắng thành thẻ nhỏ góc màn hình, vẫn giữ kết nối và góp ý
    function setMini(on) {
      E.mini = on;
      root.classList.toggle('mini', on);
      document.body.classList.toggle('annot-open', !on);
      document.body.classList.toggle('annot-mini', on);
      if (on) document.body.classList.remove('wb-chat'); else document.body.classList.toggle('wb-chat', chatOn());
      if (!on) setTimeout(() => dispatchEvent(new Event('resize')), 30);
    }
    E.setMini = setMini;
    E.onKey = (e) => {
      if (E.editing || E.mini) return;
      if (e.target.closest?.('input,textarea')) return;
      if (e.key === 'Escape') return close();
      if (e.key === ' ') { E.space = true; view.classList.add('tool-pan'); e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return undo(); }
      if (pdf && (e.key === 'PageDown' || e.key === 'PageUp')) { e.preventDefault(); return gotoPage(curPage() + (e.key === 'PageDown' ? 1 : -1)); }
      if (e.key === '+' || e.key === '=') return zoomBy(1.25);
      if (e.key === '-') return zoomBy(1 / 1.25);
      if (e.key === '0') return fitView();
      const tl = TOOLS.find((x) => x[3].toLowerCase() === e.key.toLowerCase());
      if (tl && !e.ctrlKey && !e.metaKey) setTool(tl[0]);
    };
    E.onKeyUp = (e) => { if (e.key === ' ') { E.space = false; view.classList.toggle('tool-pan', E.tool === 'pan'); } };
    E.onResize = () => { applyT(); };
    addEventListener('keydown', E.onKey);
    addEventListener('keyup', E.onKeyUp);
    addEventListener('resize', E.onResize);

    function setTool(k) {
      E.tool = k;
      toolBtns.forEach((b) => b.classList.toggle('on', b.dataset.tool === k));
      view.className = `an-view tool-${k}${pdf ? ' doc' : ''}`;
      if (k !== 'eraser') view.querySelector('.an-eraser')?.classList.add('hidden');
    }
    function toggleSide(on) { E.sideOpen = on ?? !E.sideOpen; side.classList.toggle('closed', !E.sideOpen); setTimeout(applyT, 0); }
    const px = () => SIZES[E.size] / E.scale; // độ dày nét theo đơn vị thế giới, nhìn trên màn hình luôn bằng nhau
    function toWorld(e) {
      const r = view.getBoundingClientRect();
      return { x: (e.clientX - r.left - E.tx) / E.scale, y: (e.clientY - r.top - E.ty) / E.scale };
    }
    function applyT(local) {
      if (!E) return;
      world.style.transform = `translate(${E.tx}px, ${E.ty}px) scale(${E.scale})`;
      world.style.setProperty('--inv', 1 / E.scale);
      zoomLbl.textContent = `${Math.round((pdf ? E.scale / E.fit : E.scale) * 100)}%`;
      if (pdf && E.pages.length) pageLbl.textContent = `${curPage()} / ${E.pages.length}`;
      layoutCards();
      clearTimeout(E.rt); E.rt = setTimeout(renderVisible, 90);
      if (E.presenting && !local) sendView();
    }
    function clampPan() {
      if (!E.W) return;
      const r = view.getBoundingClientRect();
      const ww = E.W * E.scale, hh = E.H * E.scale, pad = 80;
      E.tx = ww < r.width ? Math.min(Math.max(E.tx, -ww + pad), r.width - pad) : Math.min(pad, Math.max(E.tx, r.width - ww - pad));
      E.ty = Math.min(r.height - pad, Math.max(E.ty, -hh + pad));
    }
    function fitView() {
      if (!E.W) return;
      const r = view.getBoundingClientRect();
      if (pdf) { // tài liệu: vừa chiều ngang, chừa chỗ cho ghi chú bên lề
        const room = E.margin && r.width > 900 ? 300 : 24;
        E.fit = Math.min((r.width - room - 24) / E.W, 1.4);
        E.scale = E.fit; E.tx = Math.max(12, (r.width - room - E.W * E.scale) / 2); E.ty = 44;
      } else {
        E.fit = Math.min(r.width / E.W, r.height / E.H) * 0.92;
        E.scale = E.fit; E.tx = (r.width - E.W * E.scale) / 2; E.ty = (r.height - E.H * E.scale) / 2;
      }
      applyT();
    }
    function zoomAt(cx, cy, f) {
      const r = view.getBoundingClientRect();
      const ns = Math.min(10, Math.max(E.fit * 0.3, E.scale * f));
      const k = ns / E.scale;
      E.tx = cx - r.left - (cx - r.left - E.tx) * k; E.ty = cy - r.top - (cy - r.top - E.ty) * k; E.scale = ns;
      applyT();
    }
    function zoomBy(f) { userMoved(); const r = view.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); }
    // trang đang ở giữa màn hình
    function curPage() {
      if (!E.pages.length) return 1;
      const r = view.getBoundingClientRect();
      const cy = (r.height / 2 - E.ty) / E.scale;
      let best = E.pages[0];
      for (const p of E.pages) if (p.y <= cy) best = p;
      return best.i || 1;
    }
    function gotoPage(n) {
      if (!pdf || !E.pages.length) return;
      userMoved();
      const p = E.pages[Math.max(1, Math.min(E.pages.length, n)) - 1];
      E.ty = 44 - p.y * E.scale; applyT();
    }

    // ---------- PDF: chỉ vẽ các trang gần màn hình, nét theo mức phóng ----------
    let rendering = false;
    async function renderVisible() {
      if (!E || !pdf || rendering) return;
      rendering = true;
      try {
        const r = view.getBoundingClientRect();
        const y0 = -E.ty / E.scale, y1 = y0 + r.height / E.scale, span = r.height / E.scale;
        const dpr = Math.min(devicePixelRatio || 1, 2);
        const sharp = Math.min(3, Math.max(0.5, Math.ceil(E.scale * dpr * 4) / 4));
        for (const p of E.pages) {
          if (E !== session) return;
          const near = p.y + p.h > y0 - span && p.y < y1 + span;
          if (!near) { if (p.res && (p.y + p.h < y0 - span * 4 || p.y > y1 + span * 4)) { p.cv.width = 0; p.cv.height = 0; p.res = 0; } continue; }
          const want = Math.min(sharp, Math.sqrt(12e6 / (p.w * p.h))); // iPad không vẽ được canvas quá lớn (trang sẽ trắng)
          if (p.res && Math.abs(p.res - want) < 0.26) continue;
          const vp = p.pg.getViewport({ scale: (p.w / p.vw) * want });
          const cv = document.createElement('canvas');
          cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
          await p.pg.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise;
          if (E !== session) return;
          cv.className = p.cv.className; p.el.replaceChild(cv, p.cv); p.cv = cv; p.res = want;
        }
      } catch (err) { console.warn('pdf render', err); }
      finally { rendering = false; }
    }

    // ---------- vẽ / chọn ----------
    function onDown(e) {
      if (!E.W) return;
      if (e.target.closest('.an-card, .an-follow, .an-input')) return;
      if (E.editing) { E.editing.finish(); return; } // iPad: chạm ra ngoài không tự rời ô nhập
      // Apple Pencil: bỏ qua lòng bàn tay tì lên màn hình
      if (e.pointerType === 'pen') { E.penAt = Date.now(); if (E.ptrs.size && !E.pen) { E.ptrs.clear(); E.pinch = null; E.pan = null; cancelDraw(); } E.pen = true; }
      else if (e.pointerType === 'touch' && (E.pen || Date.now() - (E.penAt || 0) < 500)) return;
      try { view.setPointerCapture(e.pointerId); } catch { /* con trỏ đã nhấc */ }
      E.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (E.ptrs.size === 2) { // 2 ngón: kéo & phóng to
        cancelDraw(); userMoved(); E.tap = null; E.erasing = false; E.laser = false; E.pan = null;
        const [a, b] = [...E.ptrs.values()];
        E.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        return;
      }
      const p = toWorld(e);
      const tool = E.space || e.button === 1 ? 'pan' : E.tool;
      if (tool === 'pan') { userMoved(); E.pan = { x: e.clientX, y: e.clientY, tx: E.tx, ty: E.ty }; view.classList.add('grabbing'); return; }
      if (tool === 'eraser') { E.erasing = true; E.eraseLast = null; erase(e); return; }
      if (tool === 'text' || tool === 'pin') {
        e.preventDefault();
        if (e.pointerType === 'mouse') return askText(tool, p, e);
        E.tap = { tool, p, at: { clientX: e.clientX, clientY: e.clientY } }; return; // chạm: mở khi nhấc tay để bàn phím iPad hiện ra
      }
      if (tool === 'laser') { E.laser = true; laserDot(p, ctx.S.me?.color || '#ff3b30'); sendLive('laser', p, true); return; }
      const w = NOTE_TOOLS.has(tool) ? 2.4 / E.scale : px() * (tool === 'hl' ? 4 : 1);
      E.draw = { tool, color: E.color, w, pts: [r1(p.x), r1(p.y), r1(p.x), r1(p.y)], n: '…' };
      drawDraft('me', E.draw);
    }
    function onMove(e) {
      if (!E.W) return;
      if (E.ptrs.size && !E.ptrs.has(e.pointerId)) return; // lòng bàn tay / ngón thừa
      if (E.ptrs.has(e.pointerId)) E.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (E.pinch && E.ptrs.size === 2) {
        const [a, b] = [...E.ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        E.tx += mx - E.pinch.mx; E.ty += my - E.pinch.my;
        zoomAt(mx, my, d / E.pinch.d);
        E.pinch = { d, mx, my };
        return;
      }
      if (e.target.closest?.('.an-card')) return;
      const p = toWorld(e);
      if (E.pan) { E.tx = E.pan.tx + e.clientX - E.pan.x; E.ty = E.pan.ty + e.clientY - E.pan.y; if (pdf) clampPan(); applyT(); return; }
      if (E.tool === 'eraser') eraserRing(e);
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
      if (!E.ptrs.delete(e.pointerId)) return;
      if (e.pointerType === 'pen') { E.pen = false; E.penAt = Date.now(); }
      if (E.pinch) { if (E.ptrs.size < 2) E.pinch = null; return; }
      if (E.pan) { E.pan = null; view.classList.remove('grabbing'); return; }
      E.erasing = false;
      if (E.laser) { E.laser = false; return; }
      if (E.tap) { const k = E.tap; E.tap = null; return askText(k.tool, k.p, k.at); }
      const d = E.draw; E.draw = null;
      if (!d) return;
      const big = d.tool === 'pen' || d.tool === 'hl' || Math.hypot(d.pts[2] - d.pts[0], d.pts[3] - d.pts[1]) * E.scale > 6;
      if (!big) { clearDraft('me'); sendLive('end', {}, true); return; }
      if (d.tool === 'pen' || d.tool === 'hl') d.pts = simplify(d.pts, 0.6 / E.scale);
      if (d.tool === 'area' || d.tool === 'fix') { // vẽ xong vùng -> nhập nội dung góp ý
        const rr = view.getBoundingClientRect();
        const R = rectOf(d.pts);
        const at = { clientX: rr.left + (R.x + R.w) * E.scale + E.tx + 8, clientY: rr.top + R.y * E.scale + E.ty };
        d.pts = [r1(R.x), r1(R.y), r1(R.x + R.w), r1(R.y + R.h)];
        return askText(d.tool, null, at, d);
      }
      commit(d);
    }
    function cancelDraw() { if (E.draw) { E.draw = null; clearDraft('me'); sendLive('end', {}, true); } }
    function commit(shape) {
      socket.emit('ann-add', { msgId: m.id, shape }, (r) => {
        clearDraft('me'); sendLive('end', {}, true);
        if (r?.error) ctx.toast(t(r.error === 'noAnnotate' ? 'ann.noPermission' : 'ann.failed'));
      });
    }
    function askText(tool, p, e, draft) {
      const r = view.getBoundingClientRect();
      const ph = { pin: 'ann.pinPh', area: 'ann.areaPh', fix: 'ann.fixPh', text: 'ann.textPh' }[tool];
      const inp = h('textarea', { class: `an-input ${tool}`, rows: 2, maxlength: 1000, placeholder: t(ph),
        style: `left:${Math.max(8, Math.min(e.clientX - r.left, r.width - 290))}px;top:${Math.max(8, Math.min(e.clientY - r.top, r.height - 90))}px;--c:${E.color}` });
      view.append(inp);
      E.editing = inp;
      inp.focus({ preventScroll: true }); setTimeout(() => { if (document.activeElement !== inp) inp.focus({ preventScroll: true }); }, 0);
      const openedAt = Date.now();
      inp.finish = () => done(true);
      const done = (ok) => {
        if (E?.editing !== inp) return;
        E.editing = null; inp.remove();
        const text = inp.value.trim();
        if (!ok || !text) { if (draft) { clearDraft('me'); sendLive('end', {}, true); } return; }
        if (draft) commit({ ...draft, text });
        else commit({ tool, color: E.color, w: tool === 'pin' ? 15 / E.scale : (18 + E.size * 8) / E.scale, pts: [r1(p.x), r1(p.y)], text });
        if (NOTE_TOOLS.has(tool) && (!E.margin || narrow())) toggleSide(true);
      };
      inp.addEventListener('keydown', (ev) => { ev.stopPropagation(); if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); done(true); } if (ev.key === 'Escape') done(false); });
      inp.addEventListener('blur', () => { if (!inp.value.trim() && Date.now() - openedAt < 400) return; done(true); });
    }
    // ===== Cục tẩy: nét vẽ tay bị cắt đúng đoạn đi qua, hình khác bị xóa khi chạm =====
    const ERASE_PX = [10, 20, 40]; // bán kính trên màn hình theo 3 cỡ
    const ring = h('div', { class: 'an-eraser hidden' });
    view.append(ring);
    function eraserRing(e) {
      const r = ERASE_PX[E.size], rr = view.getBoundingClientRect();
      ring.classList.remove('hidden');
      ring.style.cssText = `width:${r * 2}px;height:${r * 2}px;left:${e.clientX - rr.left - r}px;top:${e.clientY - rr.top - r}px`;
    }
    view.addEventListener('pointerleave', () => ring.classList.add('hidden'));
    const segDist = (px, py, ax, ay, bx, by) => {
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const k = L ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L)) : 0;
      return Math.hypot(px - ax - k * dx, py - ay - k * dy);
    };
    function shapeDist(s, x, y) { // khoảng cách từ điểm tới đường viền hình (đơn vị thế giới)
      const p = s.pts;
      if (s.tool === 'line' || s.tool === 'arrow') return segDist(x, y, p[0], p[1], p[2], p[3]);
      if (s.tool === 'rect') {
        const R = rectOf(p), [a, b, c, d] = [R.x, R.y, R.x + R.w, R.y + R.h];
        return Math.min(segDist(x, y, a, b, c, b), segDist(x, y, c, b, c, d), segDist(x, y, c, d, a, d), segDist(x, y, a, d, a, b));
      }
      if (s.tool === 'ellipse') {
        const R = rectOf(p), cx = R.x + R.w / 2, cy = R.y + R.h / 2;
        let best = Infinity, px0 = cx + R.w / 2, py0 = cy;
        for (let i = 1; i <= 48; i++) { const a = (i / 48) * Math.PI * 2, px1 = cx + Math.cos(a) * R.w / 2, py1 = cy + Math.sin(a) * R.h / 2; best = Math.min(best, segDist(x, y, px0, py0, px1, py1)); px0 = px1; py0 = py1; }
        return best;
      }
      return Infinity;
    }
    function cutStroke(s, path, r) { // trả về các đoạn còn lại, hoặc null nếu không chạm
      const p = s.pts, keep = [];
      let cur = [], hit = false;
      const near = (x, y) => path.some(([ax, ay, bx, by]) => segDist(x, y, ax, ay, bx, by) <= r);
      for (let i = 0; i + 1 < p.length; i += 2) {
        const pts = [[p[i], p[i + 1]]];
        if (i + 3 < p.length) { // chia nhỏ đoạn dài để cắt đúng chỗ
          const n = Math.min(40, Math.ceil(Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]) / (r / 2)));
          for (let k = 1; k < n; k++) pts.push([p[i] + (p[i + 2] - p[i]) * k / n, p[i + 1] + (p[i + 3] - p[i + 1]) * k / n]);
        }
        for (const [x, y] of pts) {
          if (near(x, y)) { hit = true; if (cur.length >= 4) keep.push(cur); cur = []; } else cur.push(r1(x), r1(y));
        }
      }
      if (cur.length >= 4) keep.push(cur);
      return hit ? keep : null;
    }
    const newId = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');
    function erase(e) {
      const p = toWorld(e), r = ERASE_PX[E.size] / E.scale;
      const last = E.eraseLast || p; E.eraseLast = p;
      const path = [[last.x, last.y, p.x, p.y]];
      const list = ctx.shapes(m.id);
      let denied = false, changed = false;
      for (const s of [...list]) {
        if (s._del) continue;
        let gone = false, parts = null;
        if (s.tool === 'pen' || s.tool === 'hl') { parts = cutStroke(s, path, r + s.w / 2); if (!parts) continue; }
        else if (shapeDist(s, p.x, p.y) <= r + s.w / 2) gone = true;
        else {
          const el = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('[data-id]');
          gone = !!el && shapesSvg.contains(el) && el.dataset.id === s.id;
        }
        if (!gone && !parts) continue;
        if (!canDel(s)) { denied = true; continue; }
        changed = true;
        if (gone || !parts.length) { s._del = true; socket.emit('ann-del', { msgId: m.id, id: s.id }); continue; }
        const out = parts.map((pts) => ({ id: newId(), pts }));
        const i = list.indexOf(s); // cắt ngay trên máy mình để tẩy tiếp liền tay
        list.splice(i, 1, ...out.map((o) => ({ ...s, id: o.id, pts: o.pts })));
        socket.emit('ann-cut', { msgId: m.id, id: s.id, parts: out });
      }
      if (changed) E.renderShapes();
      if (denied && !E.deniedShown) { E.deniedShown = true; ctx.toast(t('ann.onlyOwn')); setTimeout(() => { E.deniedShown = false; }, 3000); }
    }
    const canDel = (s) => s.uid === S.me.uid || ctx.isMod() || m.uid === S.me.uid;
    const isOwner = () => ctx.isMod() || m.uid === S.me.uid;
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

    // ---------- dẫn dắt: cả phòng xem theo một người ----------
    function viewNow() {
      const r = view.getBoundingClientRect();
      return { x: (r.width / 2 - E.tx) / E.scale, y: (r.height / 2 - E.ty) / E.scale, w: r.width / E.scale };
    }
    function sendView(force) {
      const now = performance.now();
      if (!force && now - E.lastView < 110) { clearTimeout(E.vt); E.vt = setTimeout(() => sendView(true), 120); return; }
      E.lastView = now;
      socket.emit('ann-live', { msgId: m.id, kind: 'view', data: viewNow() });
    }
    function setPresenting(on) {
      E.presenting = on;
      presentBtn.classList.toggle('on', on);
      socket.emit('ann-live', { msgId: m.id, kind: 'present', data: { on } });
      clearInterval(E.pi);
      if (on) { E.presenter = null; E.following = false; sendView(true); E.pi = setInterval(() => sendView(true), 2500); ctx.toast(t('ann.presentingToast')); }
      renderFollow();
    }
    function userMoved() { if (E.following) { E.following = false; renderFollow(); } }
    function renderFollow() {
      followBar.classList.toggle('hidden', !E.presenting && !E.presenter);
      if (E.presenting) followBar.replaceChildren(h('span', { class: 'dot-live' }), h('span', {}, t('ann.presenting')), h('button', { class: 'btn sm', onclick: () => setPresenting(false) }, t('ann.stopPresent')));
      else if (E.presenter) followBar.replaceChildren(h('span', { class: 'dot-live' }), h('span', {}, t(E.following ? 'ann.following' : 'ann.notFollowing', { name: E.presenter.name })),
        h('button', { class: 'btn sm accent', onclick: () => { E.following = !E.following; renderFollow(); if (E.following && E.lastPV) followTo(E.lastPV); } }, t(E.following ? 'ann.unfollow' : 'ann.follow')));
    }
    function followTo(d) {
      const r = view.getBoundingClientRect();
      E.scale = Math.min(10, Math.max(0.02, r.width / d.w));
      E.tx = r.width / 2 - d.x * E.scale; E.ty = r.height / 2 - d.y * E.scale;
      world.classList.add('glide'); clearTimeout(E.gt); E.gt = setTimeout(() => world.classList.remove('glide'), 260);
      applyT(true);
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
    const pageOf = (s) => { if (!pdf) return 1; const y = anchorOf(s).y; let n = 1; for (const p of E.pages) if (p.y <= y + 1) n = p.i; return n; };
    const notesAll = () => ctx.shapes(m.id).filter((s) => !s._del && NOTE_TOOLS.has(s.tool)).sort((a, b) => (a.n || 0) - (b.n || 0));
    const passFilter = (s) => E.filter === 'all' || (E.filter === 'open' ? !s.resolved : s.resolved);
    const fmtT = (ts) => new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });

    E.renderShapes = renderShapes;
    function renderShapes() {
      if (!E || !E.W) return;
      const list = ctx.shapes(m.id).filter((s) => !s._del);
      shapesSvg.replaceChildren(...list.map((s) => shapeEl(s, ctx.annText)));
      if (E.hot) shapesSvg.querySelector(`[data-id="${E.hot}"]`)?.classList.add('hot');
      const notes = notesAll();
      const open = notes.filter((s) => !s.resolved).length;
      countEls.forEach((x) => { x.textContent = notes.length ? `${open}/${notes.length}` : '0'; });
      // danh sách bên phải (điện thoại / xem tổng quan): nhóm theo trang
      const shown = notes.filter(passFilter);
      const keep = new Set(shown.map((s) => s.id));
      for (const [id, c] of E.listCards) if (!keep.has(id)) { c.remove(); E.listCards.delete(id); }
      const kids = []; let lastPg = 0;
      for (const s of shown) {
        const pg = pageOf(s);
        if (pdf && pg !== lastPg) { kids.push(h('div', { class: 'an-pg-h' }, t('ann.page', { n: pg }))); lastPg = pg; }
        kids.push(card(E.listCards, s, true));
      }
      sideList.replaceChildren(...(kids.length ? kids : [h('div', { class: 'empty-mini' }, t(notes.length ? 'ann.noneHere' : 'ann.noNotes'))]));
      // thẻ ghi chú bên lề
      const keepM = new Set(notes.filter(passFilter).map((s) => s.id));
      for (const [id, c] of E.cards) if (!keepM.has(id)) { c.remove(); E.cards.delete(id); }
      for (const s of notes) if (keepM.has(s.id)) card(E.cards, s, false);
      layoutCards();
    }

    /** Thẻ ghi chú (dùng chung cho lề và danh sách). Giữ nguyên ô trả lời khi cập nhật để không mất chữ đang gõ. */
    function card(store, s, inList) {
      let c = store.get(s.id);
      if (!c) {
        const reply = h('textarea', { class: 'an-reply', rows: 1, maxlength: 1000, placeholder: t('ann.reply') });
        reply.addEventListener('keydown', (ev) => {
          ev.stopPropagation();
          if (ev.key === 'Enter' && !ev.shiftKey) {
            ev.preventDefault();
            const text = reply.value.trim(); if (!text) return;
            reply.disabled = true;
            socket.emit('ann-reply', { msgId: m.id, id: s.id, text }, (r) => { reply.disabled = false; if (r?.error) ctx.toast(t(r.error === 'noAnnotate' ? 'ann.noPermission' : 'ann.failed')); else { reply.value = ''; E.expanded.add(s.id); } });
          }
        });
        reply.addEventListener('input', () => { reply.style.height = 'auto'; reply.style.height = Math.min(reply.scrollHeight, 120) + 'px'; });
        c = h('div', { class: `an-card${inList ? ' in-list' : ''}`, 'data-id': s.id },
          h('div', { class: 'c-head' }), h('div', { class: 'c-body' }), h('div', { class: 'c-replies' }), h('div', { class: 'c-foot' }, reply, h('div', { class: 'c-acts' })));
        c.addEventListener('click', (ev) => {
          if (ev.target.closest('button, textarea, a')) return;
          if (s.resolved && !E.expanded.has(s.id)) E.expanded.add(s.id);
          focusOn(curShape(s.id) || s);
          if (inList && narrow()) toggleSide(false);
        });
        c.addEventListener('mouseenter', () => hot(s.id, true));
        c.addEventListener('mouseleave', () => hot(s.id, false));
        c.addEventListener('pointerdown', (ev) => ev.stopPropagation());
        c.addEventListener('wheel', (ev) => ev.stopPropagation(), { passive: true });
        store.set(s.id, c);
        if (!inList) cardsLayer.append(c);
      }
      const fix = s.tool === 'fix';
      const tx = ctx.annText(s);
      const collapsed = s.resolved && !E.expanded.has(s.id) && !inList;
      c.classList.toggle('done', !!s.resolved); c.classList.toggle('collapsed', collapsed); c.classList.toggle('fix', fix);
      c.style.setProperty('--c', s.color);
      const status = fix ? (s.status === 'accepted' ? ['ok', t('ann.accepted')] : s.status === 'rejected' ? ['bad', t('ann.rejected')] : ['', t('ann.stOpen')])
        : s.resolved ? ['ok', t('ann.resolved')] : ['', t('ann.stOpen')];
      const head = c.querySelector('.c-head');
      head.replaceChildren(
        h('span', { class: `n${fix ? ' sq' : ''}`, style: `background:${s.color};color:${darkText(s.color) ? '#1d1d1f' : '#fff'}` }, s.n),
        h('div', { class: 'who' }, h('b', {}, s.uid === S.me.uid ? t('people.you') : s.name),
          h('small', {}, `${pdf ? t('ann.pageShort', { n: pageOf(s) }) + ' · ' : ''}${fmtT(s.ts)} `, h('span', { class: `st ${status[0]}` }, status[1]))),
        (s.uid === S.me.uid || isOwner()) && !fix ? h('button', { class: 'icon-btn sm', title: t(s.resolved ? 'ann.reopen' : 'ann.resolve'), onclick: () => { socket.emit('ann-status', { msgId: m.id, id: s.id, resolved: !s.resolved }); if (s.resolved) E.expanded.add(s.id); else E.expanded.delete(s.id); } }, s.resolved ? '↺' : '✓') : '',
        canDel(s) ? h('button', { class: 'icon-btn sm', title: t('chat.delete'), html: icon('trash'), onclick: () => { if (confirm(t('ann.confirmDelNote'))) socket.emit('ann-del', { msgId: m.id, id: s.id }); } }) : '');
      c.querySelector('.c-body').replaceChildren(
        fix ? h('small', { class: 'lbl' }, t('ann.fixLabel')) : '',
        h('div', { class: `tx${fix ? ' fixtx' : ''}` }, tx),
        tx !== s.text ? h('div', { class: 'or' }, `${(s.lang || '').toUpperCase()} · ${s.text}`) : '');
      const reps = s.replies || [];
      c.querySelector('.c-replies').replaceChildren(...reps.map((r) => {
        const rt = ctx.annText(r);
        return h('div', { class: 'rep' }, h('b', { style: `color:${r.color || 'inherit'}` }, r.uid === S.me.uid ? t('people.you') : r.name), ' ', rt,
          h('small', {}, ` · ${fmtT(r.ts)}`), rt !== r.text ? h('div', { class: 'or' }, r.text) : '');
      }));
      const acts = c.querySelector('.c-acts');
      acts.replaceChildren(...(fix && isOwner() ? [
        s.status !== 'accepted' ? h('button', { class: 'btn xs ok', onclick: () => socket.emit('ann-status', { msgId: m.id, id: s.id, status: 'accepted' }) }, `✓ ${t('ann.accept')}`) : '',
        s.status !== 'rejected' ? h('button', { class: 'btn xs bad', onclick: () => socket.emit('ann-status', { msgId: m.id, id: s.id, status: 'rejected' }) }, `✕ ${t('ann.reject')}`) : '',
        s.status !== 'open' ? h('button', { class: 'btn xs', onclick: () => socket.emit('ann-status', { msgId: m.id, id: s.id, status: 'open' }) }, `↺ ${t('ann.reopen')}`) : '',
      ] : []));
      if (!inList && c._h) c._h = 0; // đo lại chiều cao
      return c;
    }
    const curShape = (id) => ctx.shapes(m.id).find((x) => x.id === id);
    function hot(id, on) {
      E.hot = on ? id : null;
      shapesSvg.querySelector(`[data-id="${id}"]`)?.classList.toggle('hot', on);
      for (const st of [E.cards, E.listCards]) st.get(id)?.classList.toggle('hot', on);
      linesSvg.querySelector(`[data-id="${id}"]`)?.classList.toggle('hot', on);
    }

    /** Xếp thẻ ghi chú bên lề, ngang hàng với chỗ được góp ý, không chồng lên nhau, có đường dẫn nối */
    function layoutCards() {
      const r = view.getBoundingClientRect();
      const on = E.margin && E.W && !narrow() && r.width > 640;
      cardsLayer.classList.toggle('hidden', !on); linesSvg.classList.toggle('hidden', !on);
      if (!on) return;
      const CW = Math.min(270, Math.max(210, r.width * 0.24));
      const docR = E.W * E.scale + E.tx;
      const x = Math.min(docR + 34, r.width - CW - 12);
      const items = [];
      for (const [id, c] of E.cards) {
        const s = curShape(id); if (!s || s._del) continue;
        const a = anchorOf(s);
        items.push({ c, s, ax: a.x * E.scale + E.tx, ay: a.y * E.scale + E.ty });
      }
      items.sort((a, b) => a.ay - b.ay || (a.s.n || 0) - (b.s.n || 0));
      let bottom = -Infinity;
      linesSvg.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
      const lines = [];
      for (const it of items) {
        it.c.style.width = `${CW}px`;
        const hgt = it.c.offsetHeight || 80;
        const y = Math.max(it.ay - 18, bottom + 10);
        it.c.style.transform = `translate(${x}px, ${y}px)`;
        bottom = y + hgt;
        const visible = y < r.height + 40 && y + hgt > -40;
        it.c.style.visibility = visible ? '' : 'hidden';
        if (!visible) continue;
        const cx = x, cy = y + 18, mx = Math.max(it.ax + 14, (it.ax + cx) / 2);
        lines.push(sv('path', { 'data-id': it.s.id, class: `ln${it.s.resolved ? ' done' : ''}${E.hot === it.s.id ? ' hot' : ''}`, d: `M${it.ax},${it.ay} C${mx},${it.ay} ${mx},${cy} ${cx},${cy}`, stroke: it.s.color }));
        lines.push(sv('circle', { class: 'ln-dot', cx: it.ax, cy: it.ay, r: 3.5, fill: it.s.color }));
      }
      linesSvg.replaceChildren(...lines);
    }
    function focusOn(s) {
      const r = view.getBoundingClientRect();
      const a = anchorOf(s);
      userMoved();
      if (!pdf && E.scale < E.fit * 1.6) E.scale = Math.min(10, E.fit * 2);
      const cx = E.margin && !narrow() ? Math.min(r.width * 0.42, r.width - 330) : r.width / 2;
      E.tx = cx - a.x * E.scale; E.ty = r.height / 2.6 - a.y * E.scale;
      world.classList.add('glide'); setTimeout(() => world.classList.remove('glide'), 260);
      applyT();
      const el = shapesSvg.querySelector(`[data-id="${s.id}"]`);
      el?.classList.add('flash'); setTimeout(() => el?.classList.remove('flash'), 1200);
    }
    E.live = (d) => {
      if (d.kind === 'draft') { drawDraft(d.from, d.data); moveCursor(d, d.data.pts.slice(-2)); }
      else if (d.kind === 'end') clearDraft(d.from);
      else if (d.kind === 'laser') { laserDot(d.data, d.color); moveCursor(d, [d.data.x, d.data.y]); }
      else if (d.kind === 'cursor') moveCursor(d, [d.data.x, d.data.y]);
      else if (d.kind === 'present') {
        if (d.data.on) {
          if (E.presenting) { E.presenting = false; presentBtn.classList.remove('on'); clearInterval(E.pi); }
          E.presenter = { id: d.from, name: d.name }; E.following = true;
          ctx.toast(t('ann.presentStarted', { name: d.name }));
        } else if (E.presenter?.id === d.from) { E.presenter = null; E.following = false; }
        renderFollow();
      } else if (d.kind === 'view') {
        if (E.presenting) return;
        if (!E.presenter || E.presenter.id !== d.from) { E.presenter = { id: d.from, name: d.name }; E.following = true; renderFollow(); }
        E.lastPV = d.data;
        if (E.following && E.W) followTo(d.data);
      }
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
      if (E.presenter && !list.some((u) => u.id === E.presenter.id)) { E.presenter = null; E.following = false; renderFollow(); }
      if (E.presenting) sendView(true); // người mới vào thấy ngay chỗ đang dẫn
    };

    // ---------- xuất ----------
    async function composePage(p, res) {
      const c = document.createElement('canvas');
      c.width = Math.round(p.w * res); c.height = Math.round(p.h * res);
      const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      if (pdf) await p.pg.render({ canvasContext: g, viewport: p.pg.getViewport({ scale: (p.w / p.vw) * res }) }).promise;
      else g.drawImage(E.img, 0, 0, c.width, c.height);
      const shapes = ctx.shapes(m.id).filter((s) => !s._del);
      const out = svg(shapes, p.w, p.h, ctx.annText, p.y);
      out.setAttribute('xmlns', NS); out.setAttribute('width', c.width); out.setAttribute('height', c.height);
      const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(out)], { type: 'image/svg+xml' }));
      await new Promise((ok) => { const im = new Image(); im.onload = () => { g.drawImage(im, 0, 0); ok(); }; im.onerror = ok; im.src = url; });
      URL.revokeObjectURL(url);
      return c;
    }
    const outName = () => `${m.file.name.replace(/\.\w+$/, '')}-gop-y.jpg`;
    async function download() {
      const c = await composePage(E.pages[0], 1);
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9)); if (!b) return;
      const a = h('a', { href: URL.createObjectURL(b), download: outName() }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    }
    // In / lưu PDF: mọi trang kèm chú thích + bảng tổng hợp góp ý
    // ---------- AI rà tài liệu ----------
    // lấy chữ từng dòng (kèm vị trí trên bảng trắng) từ pdf.js rồi gửi máy chủ để AI đề xuất góp ý
    async function pageLines(p) {
      const lib = await loadPdfLib();
      const vp = p.pg.getViewport({ scale: PDF_W / p.vw });
      const tc = await p.pg.getTextContent();
      const lines = [];
      let cur = null;
      for (const it of tc.items) {
        if (!('str' in it)) continue;
        const tx = lib.Util.transform(vp.transform, it.transform);
        const fh = Math.hypot(tx[2], tx[3]) || 10, x = tx[4], base = tx[5], w = it.width * vp.scale;
        if (cur && Math.abs(base - cur.base) < fh * 0.45 && x >= cur.x - 2) {
          if (it.str.trim() || it.str === ' ') { cur.text += (cur.right < x - fh * 0.15 && !cur.text.endsWith(' ') && !it.str.startsWith(' ') ? ' ' : '') + it.str; cur.right = Math.max(cur.right, x + w); cur.fh = Math.max(cur.fh, fh); }
        } else {
          if (cur && cur.text.trim()) lines.push(cur);
          cur = it.str.trim() ? { text: it.str, x, base, right: x + w, fh } : null;
        }
        if (it.hasEOL && cur) { if (cur.text.trim()) lines.push(cur); cur = null; }
      }
      if (cur && cur.text.trim()) lines.push(cur);
      return lines.map((l) => ({ page: p.i, text: l.text.replace(/\s+/g, ' ').trim(), x: l.x, y: p.y + l.base - l.fh * 0.85, w: l.right - l.x, h: l.fh * 1.1 }));
    }
    async function aiReview() {
      if (!E.doc) return;
      if (!confirm(t('ann.aiConfirm'))) return;
      showAi(t('ann.aiReading'));
      try {
        let lines = [], chars = 0;
        for (const p of E.pages) { const ls = await pageLines(p); for (const l of ls) { if (chars > 60000) break; lines.push(l); chars += l.text.length; } }
        if (E !== session) return;
        if (!lines.length) { showAi(null); return ctx.toast(t('ann.aiNoText')); }
        showAi(t('ann.aiWorking'));
        socket.timeout(240000).emit('ann-ai-review', { msgId: m.id, lines: lines.slice(0, 1500) }, (err, r) => {
          if (E !== session) return;
          showAi(null);
          if (err || !r || r.error) return ctx.toast(t(r?.error === 'noai' ? 'ann.aiNoKey' : r?.error === 'busy' ? 'ann.aiBusy' : r?.error === 'notext' ? 'ann.aiNoText' : 'ann.aiFail'));
          ctx.toast(r.n ? t('ann.aiDone', { n: r.n }) : t('ann.aiClean'));
          if (r.n) toggleSide(true);
        });
      } catch (e) { console.error(e); showAi(null); ctx.toast(t('ann.aiFail')); }
    }
    function showAi(text) { E.aiBar.classList.toggle('hidden', !text); if (text) E.aiBar.lastChild.textContent = text; }
    E.showAi = showAi;
    // ---------- Xuất bản đã áp dụng các đề xuất sửa được chấp nhận ----------
    function revise() {
      const ok = (ctx.shapes(m.id) || []).filter((s) => s.tool === 'fix' && s.status === 'accepted');
      if (!ok.length) return ctx.toast(t('ann.reviseNone'));
      if (!confirm(t('ann.reviseConfirm', { n: ok.length }))) return;
      ctx.toast(t('ann.revising'));
      socket.timeout(120000).emit('ann-revise', { msgId: m.id }, (err, r) => {
        if (err || !r || r.error) return ctx.toast(t(r?.error === 'gone' ? 'ann.reviseGone' : 'ann.reviseFail'));
        ctx.toast(t('ann.revised', { n: r.applied, total: r.total }));
      });
    }

    async function printExport() {
      const w = window.open('', '_blank');
      if (!w) return ctx.toast(t('ann.popupBlocked'));
      const esc = (x) => String(x ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
      w.document.write(`<!doctype html><meta charset="utf-8"><title>${esc(m.file.name)}</title><body style="font-family:Arial,sans-serif;color:#444;padding:40px">${esc(t('ann.preparing', { p: 0, n: E.pages.length }))}</body>`);
      const imgs = [];
      for (const p of E.pages) {
        if (w.closed) return;
        w.document.body.textContent = t('ann.preparing', { p: p.i || 1, n: E.pages.length });
        imgs.push((await composePage(p, 1.4)).toDataURL('image/jpeg', 0.86));
      }
      const notes = notesAll();
      const st = (s) => (s.tool === 'fix' ? (s.status === 'accepted' ? t('ann.accepted') : s.status === 'rejected' ? t('ann.rejected') : t('ann.stOpen')) : s.resolved ? t('ann.resolved') : t('ann.stOpen'));
      const rows = notes.map((s) => `<tr><td><b>${s.tool === 'fix' ? '✎' : ''}${s.n}</b></td><td>${pdf ? pageOf(s) : ''}</td><td>${esc(s.name)}</td><td>${s.tool === 'fix' ? `<i>${esc(t('ann.fixLabel'))}:</i> ` : ''}${esc(ctx.annText(s))}${(s.replies || []).map((r) => `<div class="r">↳ <b>${esc(r.name)}:</b> ${esc(ctx.annText(r))}</div>`).join('')}</td><td>${esc(st(s))}</td></tr>`).join('');
      w.document.open();
      w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${esc(m.file.name)} — ${esc(t('ann.printTitle'))}</title>
<style>@page{margin:10mm}body{margin:0;font-family:'Be Vietnam Pro',Arial,sans-serif;color:#1d1d1f}img{display:block;width:100%;page-break-after:always;margin:0 0 6mm}
h1{font-size:18px;margin:0 0 4px}p{margin:0 0 12px;color:#666;font-size:12px}table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #ddd;padding:6px 8px;text-align:left;vertical-align:top}th{background:#f4f4f6}.r{color:#555;margin-top:4px}</style></head><body>
${imgs.map((src) => `<img src="${src}">`).join('')}
<h1>${esc(t('ann.printTitle'))}: ${esc(m.file.name)}</h1><p>${esc(new Date().toLocaleString())} · ${notes.length} ${esc(t('ann.notes').toLowerCase())}</p>
${notes.length ? `<table><thead><tr><th>#</th><th>${esc(t('ann.cPage'))}</th><th>${esc(t('ann.cWho'))}</th><th>${esc(t('ann.cNote'))}</th><th>${esc(t('ann.cStatus'))}</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
<script>window.onload=()=>setTimeout(()=>print(),300)<\/script></body></html>`);
      w.document.close();
    }
    // tóm tắt góp ý -> đưa vào ô chat để gửi cho cả nhóm
    function sendSummary() {
      const notes = notesAll();
      if (!notes.length) { if (!pdf) return sendToChat(); return ctx.toast(t('ann.noNotesYet')); }
      const open = notes.filter((s) => !s.resolved).length;
      const lines = [t('ann.summaryHead', { file: m.file.name, n: notes.length, open })];
      for (const s of notes) {
        const st = s.tool === 'fix' ? (s.status === 'accepted' ? ' ✅' : s.status === 'rejected' ? ' ❌' : '') : s.resolved ? ' ✅' : '';
        lines.push(`${s.tool === 'fix' ? '✎' : '#'}${s.n}${pdf ? ` (${t('ann.pageShort', { n: pageOf(s) })})` : ''} ${s.name}: ${s.tool === 'fix' ? `${t('ann.fixLabel')} “${ctx.annText(s)}”` : ctx.annText(s)}${st}`);
      }
      ctx.insertText(lines.join('\n'));
      ctx.toast(t('ann.summaryInserted'));
      close();
    }
    async function sendToChat() {
      const c = await composePage(E.pages[0], 1);
      const b = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.9)); if (!b) return;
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
    if (E.presenting) E.ctx.socket.emit('ann-live', { msgId: E.m.id, kind: 'present', data: { on: false } });
    clearInterval(E.pi);
    E.ctx.socket.emit('ann-close', { msgId: E.m.id });
    removeEventListener('keydown', E.onKey);
    removeEventListener('keyup', E.onKeyUp);
    removeEventListener('resize', E.onResize);
    E.doc?.destroy?.();
    E.root.classList.add('hidden'); E.root.classList.remove('mini'); E.root.replaceChildren();
    document.body.classList.remove('annot-open', 'wb-chat', 'annot-mini');
    E = null;
  }
  // kết nối lại: đăng ký nhận nét vẽ của phòng trở lại, giữ nguyên trang và mức phóng đang xem
  function rejoin() {
    if (!E) return;
    const s = E;
    s.ctx.socket.emit('ann-open', { msgId: s.m.id }, (r) => { if (E === s && !r?.error && s.W) s.renderShapes(); });
  }
  function event(type, msgId, payload) {
    if (!E || E.m.id !== msgId) return;
    if (type === 'added' || type === 'deleted' || type === 'tr' || type === 'updated') E.renderShapes();
    if (type === 'cleared') { E.renderShapes(); if (payload && payload !== E.ctx.S.me?.name) E.ctx.toast(E.ctx.t('ann.clearedBy', { by: payload })); }
    if (type === 'live') E.live(payload);
    if (type === 'viewers') E.viewers(payload);
    if (type === 'ai') E.showAi?.(payload.busy ? E.ctx.t('ann.aiBy', { name: payload.by }) : null);
  }

  // ================= So sánh bản trước / sau khi sửa =================
  async function compare(ctx, mNew, mOld) {
    const { t, h, icon } = ctx;
    if (!mNew || !mOld) return ctx.toast(t('cmp.missing'));
    const marks = mNew.file.rev?.marks || [];
    const root = h('div', { class: 'cmp' });
    const cols = [0, 1].map((k) => {
      const cv = h('canvas');
      const hl = h('div', { class: 'cmp-hl' });
      return { cv, hl, el: h('div', { class: 'cmp-col' }, h('div', { class: 'cmp-lbl' }, k ? t('cmp.after', { v: mNew.file.rev?.v || 2 }) : t('cmp.before')), h('div', { class: 'cmp-page' }, cv, hl)) };
    });
    const lbl = h('span', { class: 'cmp-pn' });
    let docs = [], page = 1, n = 1;
    const go = (d) => { page = Math.max(1, Math.min(n, page + d)); draw(); };
    const onKey = (e) => { if (e.key === 'Escape') shut(); else if (e.key === 'ArrowRight') go(1); else if (e.key === 'ArrowLeft') go(-1); };
    const shut = () => { removeEventListener('keydown', onKey); docs.forEach((d) => d.destroy?.()); root.remove(); };
    const changed = [...new Set(marks.map((x) => x.page))].sort((a, b) => a - b);
    const jump = changed.length ? h('div', { class: 'cmp-jump' }, t('cmp.changed'), ...changed.map((p) => h('button', { class: 'chip', onclick: () => { page = p; draw(); } }, String(p)))) : '';
    root.append(h('div', { class: 'cmp-card glass' },
      h('header', {}, h('b', {}, `${t('cmp.title')} · ${mNew.file.name}`), h('button', { class: 'icon-btn sm', html: icon('x'), onclick: shut })),
      h('div', { class: 'cmp-nav' }, h('button', { class: 'btn sm', onclick: () => go(-1) }, '‹'), lbl, h('button', { class: 'btn sm', onclick: () => go(1) }, '›'), jump),
      h('div', { class: 'cmp-body' }, cols[0].el, cols[1].el)));
    document.body.append(root);
    addEventListener('keydown', onKey);
    lbl.textContent = t('ann.loading');
    try {
      docs = await Promise.all([openPdf(mOld.file.url), openPdf(mNew.file.url)]);
      n = Math.min(docs[0].numPages, docs[1].numPages);
      page = changed[0] || 1;
      draw();
    } catch (e) { console.error(e); lbl.textContent = t('ann.pdfFailed'); }
    async function draw() {
      lbl.textContent = t('cmp.page', { p: page, n });
      const avail = Math.max(240, Math.min(720, (innerWidth - 80) / 2));
      for (const [k, c] of cols.entries()) {
        const pg = await docs[k].getPage(page);
        const v1 = pg.getViewport({ scale: 1 });
        const vp = pg.getViewport({ scale: (avail / v1.width) * (devicePixelRatio || 1) });
        c.cv.width = vp.width; c.cv.height = vp.height;
        c.cv.style.width = `${avail}px`; c.cv.style.height = `${(avail * v1.height) / v1.width}px`;
        await pg.render({ canvasContext: c.cv.getContext('2d'), viewport: vp }).promise;
        c.hl.replaceChildren(...marks.filter((x) => x.page === page).map((x) => h('i', { class: k ? 'after' : 'before', style: `left:${x.x * 100}%;top:${x.y * 100}%;width:${x.w * 100}%;height:${x.h * 100}%`, 'data-n': x.n })));
      }
    }
  }
  window.PMAnn = { rejoin, svg, open, close, event, compare, canOpen, isPdf, current: () => E?.m.id || null };
})();
