// Áp dụng các đề xuất sửa đã được chấp nhận trên bảng trắng vào file PDF -> bản PDF mới.
// Toạ độ góp ý trên bảng trắng: các trang xếp dọc, mỗi trang rộng PDF_W đơn vị, cách nhau GAP (giống public/ann.js).
const fs = require('fs');
const path = require('path');
const { PDFDocument, rgb } = require('pdf-lib');
const fontkit = require('@pdf-lib/fontkit');

const PDF_W = 1200, GAP = 44, MAX_PAGES = 300;
const FONT_DIR = path.join(__dirname, 'node_modules', 'pdfjs-dist', 'standard_fonts');
let fontCache = null;
const fonts = () => (fontCache ||= {
  reg: fs.readFileSync(path.join(FONT_DIR, 'LiberationSans-Regular.ttf')),
  bold: fs.readFileSync(path.join(FONT_DIR, 'LiberationSans-Bold.ttf')),
});

/** Bố cục trang giống trình xem (dùng hộp cắt = vùng hiển thị của pdf.js) */
function layout(doc) {
  let y = 0;
  return doc.getPages().slice(0, MAX_PAGES).map((pg, i) => {
    const cb = pg.getCropBox();
    const rot = ((pg.getRotation().angle % 360) + 360) % 360;
    const vw = rot % 180 ? cb.height : cb.width, vh = rot % 180 ? cb.width : cb.height;
    const hh = Math.round(PDF_W * vh / vw);
    const p = { i, pg, y, h: hh, cb, rot, k: vw / PDF_W };
    y += hh + GAP;
    return p;
  });
}
const pageAt = (pages, y) => pages.find((p) => y >= p.y - GAP / 2 && y < p.y + p.h + GAP / 2) || null;

function wrap(font, text, size, maxW) {
  const out = [];
  for (const para of String(text).normalize('NFC').split(/\n/)) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const t = line ? `${line} ${w}` : w;
      if (font.widthOfTextAtSize(t, size) <= maxW || !line) line = t; else { out.push(line); line = w; }
    }
    out.push(line);
  }
  return out;
}

/**
 * @param {string} file đường dẫn PDF gốc
 * @param {Array} fixes [{ n, text, pts:[x1,y1,x2,y2], name }] - đề xuất sửa đã chấp nhận
 * @param {object} L nhãn cho trang tổng hợp { title, sub, no, page, by, text, source }
 * @returns {{ bytes: Uint8Array, marks: Array }} marks: vùng đã sửa theo tỉ lệ trang (để so sánh trước / sau)
 */
async function applyFixes(file, fixes, L) {
  const doc = await PDFDocument.load(fs.readFileSync(file), { ignoreEncryption: true });
  doc.registerFontkit(fontkit);
  const f = fonts();
  const reg = await doc.embedFont(f.reg, { subset: false });
  const bold = await doc.embedFont(f.bold, { subset: false });
  const pages = layout(doc);
  const marks = [], applied = [];
  for (const s of fixes) {
    const x1 = Math.min(s.pts[0], s.pts[2]), x2 = Math.max(s.pts[0], s.pts[2]);
    const y1 = Math.min(s.pts[1], s.pts[3]), y2 = Math.max(s.pts[1], s.pts[3]);
    const p = pageAt(pages, (y1 + y2) / 2);
    if (!p || p.rot) continue; // trang xoay: bỏ qua cho an toàn (vẫn ghi ở trang tổng hợp)
    // đơn vị bảng trắng -> điểm PDF (gốc toạ độ PDF ở góc dưới trái)
    const bx = p.cb.x + Math.max(0, x1) * p.k, bw = (Math.min(PDF_W, x2) - Math.max(0, x1)) * p.k;
    const top = (Math.max(p.y, y1) - p.y) * p.k, bot = (Math.min(p.y + p.h, y2) - p.y) * p.k;
    const bh = bot - top, by = p.cb.y + p.cb.height - bot;
    if (bw < 4 || bh < 4) continue;
    const pad = Math.min(2, bh * 0.08);
    p.pg.drawRectangle({ x: bx, y: by, width: bw, height: bh, color: rgb(1, 1, 1) });
    // cỡ chữ lớn nhất mà đoạn văn vừa khung
    let size = Math.min(14, bh * 0.75), lines;
    for (; size >= 4; size -= 0.5) {
      lines = wrap(reg, s.text, size, bw - pad * 2);
      if (lines.length * size * 1.18 <= bh - pad * 2 && lines.every((l) => reg.widthOfTextAtSize(l, size) <= bw - pad * 2 + 0.5)) break;
    }
    const lh = size * 1.18;
    let ty = by + bh - pad - size * 0.92;
    for (const ln of lines) { p.pg.drawText(ln, { x: bx + pad, y: ty, size, font: reg, color: rgb(0.05, 0.05, 0.1) }); ty -= lh; }
    // gạch mép trái màu cam đánh dấu chỗ đã sửa + số đề xuất
    p.pg.drawRectangle({ x: bx - 3, y: by, width: 1.6, height: bh, color: rgb(1, 0.54, 0) });
    p.pg.drawText(String(s.n), { x: bx - 3 - bold.widthOfTextAtSize(String(s.n), 6) - 2, y: by + bh - 6, size: 6, font: bold, color: rgb(1, 0.54, 0) });
    marks.push({ page: p.i + 1, x: (bx - p.cb.x) / p.cb.width, y: 1 - (by - p.cb.y + bh) / p.cb.height, w: bw / p.cb.width, h: bh / p.cb.height, n: s.n });
    applied.push({ ...s, page: p.i + 1 });
  }

  // trang tổng hợp thay đổi ở cuối
  const first = doc.getPage(0);
  const { width: W, height: H } = first.getSize();
  const pg = doc.addPage([W, H]);
  const m = 48, col = [m, m + 40, m + 90, m + 200];
  let y = H - m;
  pg.drawText(L.title, { x: m, y: y - 18, size: 18, font: bold, color: rgb(0.1, 0.1, 0.15) }); y -= 30;
  for (const ln of wrap(reg, L.sub, 10, W - m * 2)) { pg.drawText(ln, { x: m, y: y - 10, size: 10, font: reg, color: rgb(0.4, 0.4, 0.45) }); y -= 14; }
  y -= 12;
  const head = [L.no, L.page, L.by, L.text];
  head.forEach((tx, i) => pg.drawText(tx, { x: col[i], y: y - 10, size: 9.5, font: bold, color: rgb(0.3, 0.3, 0.35) }));
  y -= 16; pg.drawRectangle({ x: m, y, width: W - m * 2, height: 0.8, color: rgb(0.85, 0.85, 0.88) }); y -= 8;
  let cur = pg;
  for (const s of fixes) {
    const done = applied.find((a) => a.n === s.n);
    const lines = wrap(reg, s.text, 9.5, W - m - col[3]);
    if (y - lines.length * 12 < m) { cur = doc.addPage([W, H]); y = H - m; }
    cur.drawText(String(s.n), { x: col[0], y: y - 10, size: 9.5, font: bold, color: rgb(1, 0.54, 0) });
    cur.drawText(done ? String(done.page) : '—', { x: col[1], y: y - 10, size: 9.5, font: reg });
    cur.drawText(String(s.name || '').slice(0, 22), { x: col[2], y: y - 10, size: 9.5, font: reg });
    lines.forEach((ln, i) => cur.drawText(ln, { x: col[3], y: y - 10 - i * 12, size: 9.5, font: reg }));
    y -= Math.max(1, lines.length) * 12 + 8;
  }
  pg.drawText(L.source, { x: m, y: m - 20, size: 8, font: reg, color: rgb(0.55, 0.55, 0.6) });
  const bytes = await doc.save();
  return { bytes, marks, applied: applied.length };
}

module.exports = { applyFixes };
