/* Phần nặng của phông nền ảo và làm đẹp: chạy trong luồng riêng nên dù máy chậm, trang họp vẫn bấm và cuộn bình thường.
   Chỉ dùng bộ xử lý, không dùng card hình: dựng mô hình trên card hình từng làm treo cả trình duyệt vài chục giây ở máy yếu.
   Tách người: MediaPipe Selfie Segmentation chạy bằng TensorFlow Lite (xem seg/README.md). */
'use strict';
const MW = 256, MH = 144; // cỡ ảnh mô hình nhận
// bước cuối của mô hình (bộ chạy không có phép này): nhân 16 kênh với ô 2x2 rồi lấy sigmoid
const KW = Float32Array.from([-0.68994,0.64795,-0.72656,2.002,-0.45752,-0.093994,0.38818,1.2422,-4.6328,-0.47632,-0.92041,0.027084,0.040741,0.030899,0.90869,-0.59082,-0.64795,0.60645,-0.71338,2.2129,0.48242,-0.10431,0.74854,1.0225,-6.8828,-0.48682,-0.72656,-0.45508,0.064575,0.025284,0.14294,-0.56152,-0.70947,0.78027,-0.70117,3.3535,-0.13147,0.81592,0.027481,1.8828,-4.6406,-0.1134,-1.252,0.38696,0.5957,-0.56592,0.64697,-0.81104,-0.6748,0.74463,-0.69336,3.3477,0.88428,0.91162,0.22522,1.6514,-6.2695,-0.089355,-0.9458,-0.25293,0.63916,-0.58057,-0.027451,-0.77881]), KB = 0.27344;
const TIERS = [480, 640, 960]; // cạnh dài của hình gửi đi
const canvas = (w, h) => new OffscreenCanvas(w, h);
const ctx = (c) => c.getContext('2d', { willReadFrequently: true }); // giữ ảnh trong bộ nhớ thường, không qua card hình
const now = () => performance.now();
let opts = { bg: 'none' }, gen = 0, acked = -1, bgImg = null, bgKey = '', bgAt = '';
let seg = null, segWait = null, hasMask = false, dead = false;
let tier = 1, top = 2, most = 2, cost = 0, n = 0, since = 0, slowAt = 0, drawn = 0, freeAt = 0, segCost = 0, segAt = 0;
let W = 0, H = 0, out, ox, src, sx, man, mx, back, bx; // out: hình gửi đi, src: hình camera, man: người đã tách, back: phông đã cắt đúng cỡ
const mini = canvas(MW, MH), nx = ctx(mini), mask = canvas(MW, MH), kx = ctx(mask), maskPx = new ImageData(MW, MH), prob = new Float32Array(MW * MH);
const beautyOn = () => opts.smooth > 0 || opts.bright > 0 || opts.warm > 0;
const isOn = () => (opts.bg && opts.bg !== 'none') || beautyOn();

async function initSeg() {
  importScripts('/seg/tflite.js');
  const [m, file] = await Promise.all([self.tflite_web_api_ModuleFactory({ locateFile: (f) => `/seg/${f}`, print() {}, printErr() {} }), fetch('/seg/person.tflite').then((r) => { if (!r.ok) throw new Error('model'); return r.arrayBuffer(); })]);
  const p = m._malloc(file.byteLength); m.HEAPU8.set(new Uint8Array(file), p);
  const r = m.TFLiteWebModelRunner.CreateFromBufferAndOptions(p, file.byteLength, { numThreads: 1, enableProfiling: false, maxProfilingBufferEntries: 1 });
  if (!r.ok()) throw new Error(r.errorMessage());
  const run = r.value(); seg = { run, i: run.GetInputs().get(0), o: run.GetOutputs().get(0) };
}
function segment() {
  nx.drawImage(src, 0, 0, MW, MH); const px = nx.getImageData(0, 0, MW, MH).data, inp = seg.i.data();
  for (let a = 0, b = 0; a < px.length; a += 4) { inp[b++] = px[a] / 255; inp[b++] = px[a + 1] / 255; inp[b++] = px[a + 2] / 255; }
  if (!seg.run.Infer()) throw new Error('infer');
  const f = seg.o.data(), q = maskPx.data, t0 = now(), keep = hasMask ? 0.35 * Math.max(0, 1 - (t0 - segAt) / 120) : 0, HW = MW / 2; // trộn với khung trước để viền không rung; khung thưa thì gần như không trộn
  for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
    let s = KB, a = ((y >> 1) * HW + (x >> 1)) * 16, k = ((y & 1) * 2 + (x & 1)) * 16;
    for (let c = 0; c < 16; c++) s += f[a++] * KW[k++];
    const i = y * MW + x, v = prob[i] = prob[i] * keep + (1 / (1 + Math.exp(-s))) * (1 - keep);
    let t = (v - 0.36) / 0.34; t = t < 0 ? 0 : t > 1 ? 1 : t; q[i * 4 + 3] = t * t * (3 - 2 * t) * 255;
  }
  kx.putImageData(maskPx, 0, 0); hasMask = true; segAt = t0;
}
function size(vw, vh) {
  const k = Math.min(1, TIERS[tier] / Math.max(vw, vh)), w = Math.round(vw * k / 2) * 2, h = Math.round(vh * k / 2) * 2;
  if (w === W && h === H) return; W = w; H = h; bgAt = '';
  out = canvas(w, h); ox = ctx(out); src = canvas(w, h); sx = ctx(src); man = canvas(w, h); mx = ctx(man); back = canvas(w, h); bx = ctx(back);
}
// ---------- làm mờ ở ảnh rất nhỏ rồi phóng lên: nhanh, và đã mờ thì không ai thấy khác ----------
const small = {};
function shrink(key, w, h, from) { let s = small[key]; if (!s || s.w !== w || s.h !== h) { const c = canvas(w, h); s = small[key] = { w, h, c, x: ctx(c) }; } s.x.drawImage(from, 0, 0, w, h); return s; }
function boxBlur(a, w, h, ch, r) {
  const t = new Float32Array(a.length), d = 2 * r + 1;
  for (const [src2, dst, len, cnt, st, ln] of [[a, t, w, h, ch, w * ch], [t, a, h, w, w * ch, ch]]) for (let j = 0; j < cnt; j++) for (let c = 0; c < ch; c++) {
    const o = j * ln + c; let s = src2[o] * (r + 1); for (let i = 1; i <= r; i++) s += src2[o + Math.min(i, len - 1) * st];
    for (let i = 0; i < len; i++) { dst[o + i * st] = s / d; s += src2[o + Math.min(i + r + 1, len - 1) * st] - src2[o + Math.max(i - r, 0) * st]; }
  }
}
function blurBack(strong) {
  const w = strong ? 96 : 160, h = Math.max(2, Math.round(w * H / W)), s = shrink('b', w, h, src), im = s.x.getImageData(0, 0, w, h), p = im.data, a = new Float32Array(w * h * 4);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { // bỏ phần người ra trước, nếu không màu áo và da loang quanh viền
    const m = hasMask ? prob[Math.min(MH - 1, (y * MH / h) | 0) * MW + Math.min(MW - 1, (x * MW / w) | 0)] : 0, k = m > 0.3 ? 0.002 : m > 0.06 ? 0.15 : 1;
    a[i * 4] = p[i * 4] * k; a[i * 4 + 1] = p[i * 4 + 1] * k; a[i * 4 + 2] = p[i * 4 + 2] * k; a[i * 4 + 3] = k;
  }
  const r = hasMask ? (strong ? 4 : 2) : 5; boxBlur(a, w, h, 4, r); boxBlur(a, w, h, 4, r); boxBlur(a, w, h, 4, r);
  for (let i = 0; i < a.length; i += 4) { const k = 1 / a[i + 3]; p[i] = a[i] * k; p[i + 1] = a[i + 1] * k; p[i + 2] = a[i + 2] * k; p[i + 3] = 255; }
  s.x.putImageData(im, 0, 0); return s.c;
}
// ---------- làm đẹp: giảm chi tiết nhỏ trên da, giữ nguyên cạnh mắt, mũi, tóc ----------
const ramp = (v, a, b) => { const t = v <= a ? 0 : v >= b ? 1 : (v - a) / (b - a); return t * t * (3 - 2 * t); };
function beautify() {
  const w = Math.round(W / 4), h = Math.round(H / 4), s = shrink('f', w, h, src), im = s.x.getImageData(0, 0, w, h), p = im.data, a = Float32Array.from(p);
  boxBlur(a, w, h, 4, 1); boxBlur(a, w, h, 4, 1);
  const smo = opts.smooth / 100, bri = opts.bright / 100, war = opts.warm / 100, skin = new Float32Array(w * h);
  for (let i = 0, j = 0; i < a.length; i += 4, j++) {
    const r = a[i] / 255, g = a[i + 1] / 255, b = a[i + 2] / 255, cr = 0.5 * r - 0.419 * g - 0.081 * b, cb = -0.169 * r - 0.331 * g + 0.5 * b;
    skin[j] = ramp(cr, 0.012, 0.045) * (1 - ramp(cr, 0.17, 0.23)) * ramp(cb, -0.26, -0.18) * (1 - ramp(cb, -0.004, 0.03));
  }
  const full = sx.getImageData(0, 0, W, H), q = full.data, fr = 1 + 0.07 * war, fg = 1 + 0.012 * war, fb = 1 - 0.085 * war;
  for (let y = 0, i = 0; y < H; y++) {
    const fy = Math.min(h - 1.001, Math.max(0, (y + 0.5) / 4 - 0.5)), y0 = fy | 0, ty = fy - y0;
    for (let x = 0; x < W; x++, i += 4) {
      const fx = Math.min(w - 1.001, Math.max(0, (x + 0.5) / 4 - 0.5)), x0 = fx | 0, tx = fx - x0, k = y0 * w + x0;
      const w0 = (1 - tx) * (1 - ty), w1 = tx * (1 - ty), w2 = (1 - tx) * ty, w3 = tx * ty, z = skin[k] * w0 + skin[k + 1] * w1 + skin[k + w] * w2 + skin[k + w + 1] * w3;
      let r = q[i], g = q[i + 1], b = q[i + 2];
      if (smo > 0 && z > 0.02) {
        const c = k * 4, d = c + w * 4, r1 = a[c] * w0 + a[c + 4] * w1 + a[d] * w2 + a[d + 4] * w3, g1 = a[c + 1] * w0 + a[c + 5] * w1 + a[d + 1] * w2 + a[d + 5] * w3, b1 = a[c + 2] * w0 + a[c + 6] * w1 + a[d + 2] * w2 + a[d + 6] * w3;
        const dr = r - r1, dg = g - g1, db = b - b1, e = (dr * dr + dg * dg + db * db) / 1500, m = smo * z * 0.85 / (1 + e * e); // khác nhiều là cạnh thật: giữ
        r -= dr * m; g -= dg * m; b -= db * m;
      }
      if (bri > 0) { const l = bri * (0.35 + 0.65 * z) * 1.25 / 255; r += r * (255 - r) * l; g += g * (255 - g) * l; b += b * (255 - b) * l; }
      q[i] = r * fr + 4.6 * war * z; q[i + 1] = g * fg; q[i + 2] = b * fb;
    }
  }
  return full;
}
function draw() {
  const bg = opts.bg || 'none', blur = bg === 'blur1' || bg === 'blur2', px = beautyOn() ? beautify() : null; drawn++;
  if (bg === 'none') { if (px) ox.putImageData(px, 0, 0); else ox.drawImage(src, 0, 0); return true; }
  if (!hasMask || (!blur && bgKey !== bg)) { ox.drawImage(blurBack(true), 0, 0, W, H); return false; } // chưa sẵn sàng: làm mờ toàn khung, không để lộ phòng thật
  if (px) mx.putImageData(px, 0, 0); else { mx.globalCompositeOperation = 'copy'; mx.drawImage(src, 0, 0); }
  mx.globalCompositeOperation = 'destination-in'; mx.drawImage(mask, 0, 0, W, H); mx.globalCompositeOperation = 'source-over';
  if (blur) ox.drawImage(blurBack(bg === 'blur2'), 0, 0, W, H);
  else {
    if (bgAt !== bgKey) { const k = Math.max(W / bgImg.width, H / bgImg.height), w = bgImg.width * k, h = bgImg.height * k; bx.drawImage(bgImg, (W - w) / 2, (H - h) / 2, w, h); bgAt = bgKey; }
    ox.drawImage(back, 0, 0);
  }
  ox.drawImage(man, 0, 0); return true;
}
async function loadBg(key, url) {
  try { const i = await createImageBitmap(await (await fetch(url)).blob()); if (opts.bg !== key) return i.close(); bgImg?.close(); bgImg = i; bgKey = key; bgAt = ''; }
  catch (e) { if (opts.bg === key) fail(e); }
}
/** Xử lý một khung; trả true nếu out có hình mới */
function frame(img, vw, vh) {
  if (!isOn()) return false;
  const t = now(), g = gen; size(vw, vh); sx.drawImage(img, 0, 0, W, H);
  if (opts.bg !== 'none') {
    if (!seg) segWait ||= initSeg().catch(fail); // nền tảng đang dựng: khung vẫn chảy, hình mờ toàn phần
    else { segment(); const ms = now() - t; segCost = segCost ? segCost * 0.85 + ms * 0.15 : ms; } // tách lại ở mọi khung: dùng lại viền cũ là hé phòng thật khi người cử động
  }
  const ok = draw(), ms = now() - t; adapt(ms); freeAt = now() + Math.min(150, ms * 0.35); // luôn chừa thời gian cho phần còn lại của máy
  if (ok && acked !== g) { acked = g; postMessage({ k: 'ready', gen: g }); }
  return true;
}
function adapt(ms) {
  if (++n < 5) return; // vài khung đầu còn đang dựng
  cost = cost ? cost * 0.9 + ms * 0.1 : ms;
  if (now() - since < 1500) return;
  if (cost > 30 && tier > 0) { tier--; top = tier; cost = 0; since = now(); } // máy yếu: hạ độ nét, nửa phút sau mới thử nâng lại
  else if (cost < 11 && (tier < top || (tier < most && now() - since > 30000))) { tier++; cost = 0; since = now(); }
  else if (tier === 0 && cost > 1200) { slowAt ||= now(); if (now() - slowAt > 20000) fail(`slow ${Math.round(cost)}ms`); } else slowAt = 0; // chậm nhất thời (máy nóng, đang bận) thì chịu ít hình, không tắt camera của người dùng
}
function fail(e) { if (dead) return; dead = true; postMessage({ k: 'fail', why: String(e?.message || e) }); }
setInterval(() => postMessage({ k: 'stat', drawn, ms: Math.round(cost), seg: Math.round(segCost * 10) / 10, W, H, hasMask, tier }), 1000);

// Chrome, Edge trên máy tính: khung hình đi thẳng camera -> luồng này -> người xem, trang chính không chạm vào
async function pipe(readable, writable) {
  const rd = readable.getReader(), wr = writable.getWriter();
  for (;;) {
    const { value: f, done } = await rd.read(); if (done || dead) { f?.close(); break; }
    if (now() < freeAt) { f.close(); continue; }
    let o = null;
    try { if (frame(f, f.displayWidth, f.displayHeight)) o = new VideoFrame(out, { timestamp: f.timestamp }); } finally { f.close(); }
    if (o) await wr.write(o);
  }
}
onmessage = ({ data: d }) => {
  try {
    if (d.k === 'init') { top = most = d.top; tier = Math.min(top, 1); if (d.readable) pipe(d.readable, d.writable).catch(fail); }
    else if (d.k === 'opts') { if (opts.bg === 'none') hasMask = false; opts = d.opts; gen = d.gen; if (d.url) { bgKey = ''; loadBg(opts.bg, d.url); } }
    else if (d.k === 'frame') { // các trình duyệt khác: trang chính gửi ảnh, nhận lại ảnh
      let b = null; try { if (!dead && frame(d.b, d.b.width, d.b.height)) b = out.transferToImageBitmap(); } finally { d.b.close(); }
      postMessage({ k: 'frame', b, wait: Math.max(0, freeAt - now()) }, b ? [b] : []);
    }
  } catch (e) { fail(e); }
};
