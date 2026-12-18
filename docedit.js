// Mở, đồng bộ và lưu lại file Word (.docx) / Excel (.xlsx, .csv) để sửa chung trong phòng họp.
// Excel: giữ nguyên định dạng file gốc, chỉ ghi đè các ô đã sửa (công thức Excel tự tính lại khi mở).
// Word: chuyển sang HTML đơn giản để sửa, khi lưu dựng lại .docx (giữ tiêu đề, chữ đậm/nghiêng/gạch, danh sách, bảng, căn lề).
const fs = require('fs');
const { parse } = require('node-html-parser');
// thư viện nặng chỉ nạp khi có người mở file, để máy chủ khởi động nhanh
let _x, _m, _d;
const X = () => (_x ||= require('exceljs'));
const M = () => (_m ||= require('mammoth'));
const W = () => (_d ||= require('docx'));

const MAX_ROWS = 5000, MAX_COLS = 104;
const kindOf = (f) => {
  const n = String(f?.name || '').toLowerCase();
  if (/\.xlsx$/.test(n) || /spreadsheetml/.test(f?.mime || '')) return 'xlsx';
  if (/\.csv$/.test(n) || /text\/csv/.test(f?.mime || '')) return 'csv';
  if (/\.docx$/.test(n) || /wordprocessingml/.test(f?.mime || '')) return 'docx';
  return null;
};
const rid = () => Math.random().toString(36).slice(2, 10);

// ---------- Excel ----------
function cellRaw(cell) {
  const v = cell.value;
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if ('formula' in v || 'sharedFormula' in v) {
      const f = cell.formula; // ExcelJS dịch sẵn công thức dùng chung cho từng ô
      if (f) return `=${f}`;
      return v.result instanceof Date ? v.result.toISOString().slice(0, 10) : v.result ?? '';
    }
    if (v.richText) return v.richText.map((x) => x.text).join('');
    if ('text' in v && 'hyperlink' in v) return String(v.text?.richText ? v.text.richText.map((x) => x.text).join('') : v.text);
    if ('error' in v) return String(v.error);
    return String(cell.text ?? '');
  }
  return v;
}
// ---------- Định dạng ô (màu, chữ, viền, căn lề) để hiển thị giống Excel ----------
const THEME = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47'];
const INDEXED = { 8: '000000', 9: 'FFFFFF', 10: 'FF0000', 11: '00FF00', 12: '0000FF', 13: 'FFFF00', 22: 'C0C0C0', 23: '808080' };
function colorOf(c) {
  if (!c) return null;
  let hex = c.argb ? String(c.argb).slice(-6) : c.theme != null ? THEME[c.theme] : c.indexed != null ? INDEXED[c.indexed] : null;
  if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return null;
  if (c.tint) {
    const t = Number(c.tint);
    hex = [0, 2, 4].map((i) => { const v = parseInt(hex.slice(i, i + 2), 16); return Math.round(t < 0 ? v * (1 + t) : v + (255 - v) * t).toString(16).padStart(2, '0'); }).join('');
  }
  return `#${hex.toLowerCase()}`;
}
const BW = { thin: 1, hair: 1, dotted: 1, dashed: 1, dashDot: 1, dashDotDot: 1, medium: 2, mediumDashed: 2, mediumDashDot: 2, mediumDashDotDot: 2, slantDashDot: 2, thick: 3, double: 3 };
function styleOf(cell) {
  const f = cell.font || {}, a = cell.alignment || {}, fill = cell.fill, b = cell.border || {};
  const s = {};
  if (f.bold) s.b = 1; if (f.italic) s.i = 1; if (f.underline) s.u = 1; if (f.strike) s.x = 1;
  if (f.size) s.z = f.size;
  const fc = colorOf(f.color); if (fc && fc !== '#000000') s.c = fc;
  if (fill?.type === 'pattern' && fill.pattern && fill.pattern !== 'none') { const bg = colorOf(fill.fgColor) || colorOf(fill.bgColor); if (bg) s.bg = bg; }
  if (a.horizontal && a.horizontal !== 'general') s.h = a.horizontal === 'centerContinuous' ? 'center' : a.horizontal;
  if (a.vertical) s.v = a.vertical;
  if (a.wrapText) s.w = 1;
  if (a.indent) s.n = a.indent;
  for (const [side, k] of [['top', 't'], ['left', 'l'], ['bottom', 'bo'], ['right', 'r']]) {
    const x = b[side]; if (!x?.style) continue;
    s[k] = `${BW[x.style] || 1}px ${x.style === 'double' ? 'double' : /dot/i.test(x.style) ? 'dotted' : /dash/i.test(x.style) ? 'dashed' : 'solid'} ${colorOf(x.color) || '#000000'}`;
  }
  return Object.keys(s).length ? s : null;
}

async function loadSheet(file, kind) {
  const wb = new (X().Workbook)();
  if (kind === 'csv') await wb.csv.readFile(file); else await wb.xlsx.readFile(file);
  const sheets = [];
  // tên đặt cho ô/vùng (Name Manager) để công thức như =SoLon*GiaQua tính được
  const names = {};
  for (const d of wb.definedNames?.model || []) if (d?.name && d.ranges?.[0] && !/^_xlnm\./i.test(d.name)) names[d.name.toUpperCase()] = d.ranges[0];
  wb.eachSheet((ws) => {
    const cells = {}, cache = {}, fmt = {}, sty = {}, styles = [], styleIdx = new Map();
    let rows = 0, cols = 0;
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      if (r > MAX_ROWS) return;
      row.eachCell({ includeEmpty: true }, (cell, c) => {
        if (c > MAX_COLS) return;
        if (cell.isMerged && cell.master !== cell) return;
        const st = styleOf(cell);
        if (st) {
          const sk = JSON.stringify(st);
          if (!styleIdx.has(sk)) { styleIdx.set(sk, styles.length); styles.push(st); }
          sty[`${r - 1},${c - 1}`] = styleIdx.get(sk);
          if (st.bg || st.t || st.bo || st.l || st.r) { rows = Math.max(rows, r); cols = Math.max(cols, c); }
        }
        const raw = cellRaw(cell);
        if (raw === '' || raw == null) return;
        const k = `${r - 1},${c - 1}`;
        cells[k] = raw;
        // kết quả Excel đã tính sẵn: dùng khi trình duyệt chưa tính được hàm đó
        if (typeof raw === 'string' && raw.startsWith('=')) {
          const res = cell.value?.result;
          if (res != null && !(typeof res === 'object' && !(res instanceof Date))) cache[k] = [raw, res instanceof Date ? res.toISOString().slice(0, 10) : res];
        }
        const nf = cell.numFmt;
        if (nf && nf !== 'General' && /[0#%]/.test(nf)) fmt[k] = String(nf).slice(0, 40);
        rows = Math.max(rows, r); cols = Math.max(cols, c);
      });
    });
    const widths = [];
    for (let c = 1; c <= Math.max(cols, 1); c++) { const w = ws.getColumn(c).width; widths.push(w ? Math.round(Math.min(60, Math.max(4, w)) * 7.5) : 0); }
    const merges = Object.keys(ws._merges || {}).map((k) => ws._merges[k].model).filter(Boolean)
      .map((m) => ({ r: m.top - 1, c: m.left - 1, rs: m.bottom - m.top + 1, cs: m.right - m.left + 1 }));
    const rowH = [];
    for (let r = 1; r <= Math.min(rows, MAX_ROWS); r++) { const hh = ws.getRow(r).height; rowH.push(hh ? Math.round(hh * 4 / 3) : 0); }
    const view = (ws.views || [])[0] || {};
    const freeze = view.state === 'frozen' ? { r: Math.min(view.ySplit || 0, 50), c: Math.min(view.xSplit || 0, 20) } : null;
    sheets.push({ name: ws.name, cells, cache, fmt, sty, styles, rowH, freeze, noGrid: view.showGridLines === false, rows, cols, widths, merges, dirty: {}, hidden: !!(ws.state && ws.state !== 'visible') });
  });
  if (!sheets.length) sheets.push({ name: 'Sheet1', cells: {}, rows: 0, cols: 0, widths: [], merges: [], dirty: {} });
  return { kind: 'sheet', sheets, names };
}
const typed = (raw) => {
  if (raw === '' || raw == null) return null;
  const s = String(raw);
  if (s.startsWith('=') && s.length > 1) return { formula: s.slice(1) };
  if (/^-?\d+(\.\d+)?$/.test(s.trim())) return Number(s);
  if (/^(true|false)$/i.test(s.trim())) return /^true$/i.test(s.trim());
  return s;
};
async function buildSheet(state, src, kind) {
  const wb = new (X().Workbook)();
  if (src && fs.existsSync(src)) { if (kind === 'csv') await wb.csv.readFile(src); else await wb.xlsx.readFile(src); }
  for (const sh of state.sheets) {
    let ws = wb.getWorksheet(sh.name);
    if (!ws) ws = wb.addWorksheet(sh.name);
    for (const key of Object.keys(sh.dirty || {})) {
      const [r, c] = key.split(',').map(Number);
      const cell = ws.getCell(r + 1, c + 1);
      cell.value = typed(sh.cells[key]);
    }
  }
  wb.calcProperties = { ...(wb.calcProperties || {}), fullCalcOnLoad: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------- Word ----------
function splitBlocks(html) {
  const root = parse(`<div>${html}</div>`);
  const order = [], blocks = {};
  for (const n of root.firstChild.childNodes) {
    let h;
    if (n.nodeType === 3) { const t = n.text.trim(); if (!t) continue; h = `<p>${t}</p>`; } else h = n.toString();
    const id = rid(); order.push(id); blocks[id] = h;
  }
  if (!order.length) { const id = rid(); order.push(id); blocks[id] = '<p><br></p>'; }
  return { order, blocks };
}
async function loadDocx(file) {
  const { value } = await M().convertToHtml({ path: file }, {
    styleMap: ['u => u', 'strike => s'],
    convertImage: M().images.imgElement(() => ({ src: '' })), // ảnh không sửa được ở đây: bỏ qua
  });
  return { kind: 'doc', ...splitBlocks(value.replace(/<img[^>]*>/g, '')) };
}
const HEADK = () => { const { HeadingLevel } = W(); return { h1: HeadingLevel.HEADING_1, h2: HeadingLevel.HEADING_2, h3: HeadingLevel.HEADING_3, h4: HeadingLevel.HEADING_4, h5: HeadingLevel.HEADING_5, h6: HeadingLevel.HEADING_6 }; };
const ALIGNK = () => { const { AlignmentType } = W(); return { center: AlignmentType.CENTER, right: AlignmentType.RIGHT, justify: AlignmentType.JUSTIFIED, left: AlignmentType.LEFT }; };
const alignOf = (el) => { const m = /text-align:\s*(\w+)/i.exec(el.getAttribute?.('style') || ''); return m ? ALIGNK()[m[1].toLowerCase()] : undefined; };
const decode = (s) => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function runs(node, fmt = {}) {
  const { TextRun, ExternalHyperlink } = W();
  const out = [];
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { const t = decode(n.rawText); if (t) out.push(new TextRun({ text: t, ...fmt })); continue; }
    const tag = n.rawTagName?.toLowerCase();
    if (tag === 'br') { out.push(new TextRun({ text: '', break: 1, ...fmt })); continue; }
    const f = { ...fmt };
    if (tag === 'b' || tag === 'strong') f.bold = true;
    if (tag === 'i' || tag === 'em') f.italics = true;
    if (tag === 'u') f.underline = {};
    if (tag === 's' || tag === 'strike' || tag === 'del') f.strike = true;
    if (tag === 'sup') f.superScript = true;
    if (tag === 'sub') f.subScript = true;
    const st = n.getAttribute?.('style') || '';
    if (/font-weight:\s*(bold|[6-9]00)/i.test(st)) f.bold = true;
    if (/font-style:\s*italic/i.test(st)) f.italics = true;
    if (/text-decoration[^;]*underline/i.test(st)) f.underline = {};
    const col = /(?:^|;)\s*color:\s*#([0-9a-f]{6})/i.exec(st); if (col) f.color = col[1];
    if (tag === 'a' && n.getAttribute('href') && /^https?:/i.test(n.getAttribute('href'))) {
      out.push(new ExternalHyperlink({ link: n.getAttribute('href'), children: runs(n, { ...f, style: 'Hyperlink' }) }));
      continue;
    }
    out.push(...runs(n, f));
  }
  return out;
}
function blocksOf(node, out, level = 0) {
  const { Paragraph, TextRun, Table, TableRow, TableCell, WidthType } = W(); const HEAD = HEADK();
  for (const n of node.childNodes) {
    if (n.nodeType === 3) { const t = decode(n.rawText).trim(); if (t) out.push(new Paragraph({ children: [new TextRun(t)] })); continue; }
    const tag = n.rawTagName?.toLowerCase();
    if (!tag) continue;
    if (HEAD[tag]) out.push(new Paragraph({ heading: HEAD[tag], alignment: alignOf(n), children: runs(n) }));
    else if (tag === 'p' || tag === 'div' && !n.querySelector('p,h1,h2,h3,ul,ol,table')) out.push(new Paragraph({ alignment: alignOf(n), children: runs(n) }));
    else if (tag === 'blockquote') out.push(new Paragraph({ indent: { left: 720 }, children: runs(n, { italics: true }) }));
    else if (tag === 'ul' || tag === 'ol') {
      for (const li of n.childNodes.filter((x) => x.rawTagName?.toLowerCase() === 'li')) {
        const own = parse('<i></i>').firstChild; // gom phần chữ của mục, tách danh sách con
        const subs = [];
        for (const c of li.childNodes) { const tg = c.rawTagName?.toLowerCase(); if (tg === 'ul' || tg === 'ol') subs.push(c); else own.appendChild(c); }
        out.push(new Paragraph({ children: runs(own), ...(tag === 'ul' ? { bullet: { level } } : { numbering: { reference: 'num', level } }) }));
        for (const s of subs) blocksOf(parse(`<i>${s.toString()}</i>`).firstChild, out, Math.min(level + 1, 5));
      }
    } else if (tag === 'table') {
      const rows = n.querySelectorAll('tr').map((tr) => new TableRow({
        children: tr.childNodes.filter((c) => /^t[dh]$/i.test(c.rawTagName || '')).map((td) => {
          const inner = []; blocksOf(td, inner);
          return new TableCell({ columnSpan: Number(td.getAttribute('colspan')) || undefined, children: inner.length ? inner : [new Paragraph('')] });
        }),
      })).filter((r) => r.options?.children?.length !== 0);
      if (rows.length) out.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows }));
    } else if (tag === 'hr') out.push(new Paragraph({ border: { bottom: { style: 'single', size: 6, color: '999999', space: 1 } }, children: [] }));
    else blocksOf(n, out, level);
  }
}
async function buildDocx(state) {
  const { Document, Packer, Paragraph, AlignmentType, LevelFormat } = W();
  const html = state.order.map((id) => state.blocks[id] || '').join('');
  const children = [];
  blocksOf(parse(`<div>${html}</div>`).firstChild, children);
  const levels = [0, 1, 2, 3, 4, 5].map((l) => ({ level: l, format: LevelFormat.DECIMAL, text: `%${l + 1}.`, alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720 * (l + 1), hanging: 360 } } } }));
  const doc = new Document({
    styles: { default: { document: { run: { font: 'Arial', size: 24 } } } },
    numbering: { config: [{ reference: 'num', levels }] },
    sections: [{ children: children.length ? children : [new Paragraph('')] }],
  });
  return Packer.toBuffer(doc);
}

async function load(file, f) {
  const k = kindOf(f);
  if (k === 'docx') return loadDocx(file);
  if (k === 'xlsx' || k === 'csv') return loadSheet(file, k);
  throw Object.assign(new Error('unsupported'), { code: 'unsupported' });
}
async function build(state, src, f) {
  const k = kindOf(f);
  if (state.kind === 'doc') return { buf: await buildDocx(state), ext: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  return { buf: await buildSheet(state, src, k), ext: 'xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
}
module.exports = { kindOf, load, build, splitBlocks, MAX_ROWS, MAX_COLS };
