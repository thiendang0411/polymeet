/* Phần nặng của phông nền ảo và làm đẹp: chạy trong luồng riêng nên dù máy chậm, trang họp vẫn bấm và cuộn bình thường.
   Tách người chỉ dùng bộ xử lý: dựng mô hình trên card hình từng làm treo cả trình duyệt vài chục giây ở máy yếu.
   Ghép hình dùng một phép vẽ WebGL nhỏ ở đúng độ nét của camera; không có WebGL thì ghép bằng bộ xử lý ở cỡ nhỏ hơn.
   Tách người: MediaPipe Selfie Segmentation chạy bằng TensorFlow Lite (xem seg/README.md). */
'use strict';
const SEG = self.location.search === '?seg'; // cùng tệp này, chạy riêng phần mô hình
const MW = 256, MH = 144; // cỡ ảnh mô hình nhận
// bước cuối của mô hình (bộ chạy không có phép này): nhân 16 kênh với ô 2x2 rồi lấy sigmoid
const KW = Float32Array.from([-0.68994,0.64795,-0.72656,2.002,-0.45752,-0.093994,0.38818,1.2422,-4.6328,-0.47632,-0.92041,0.027084,0.040741,0.030899,0.90869,-0.59082,-0.64795,0.60645,-0.71338,2.2129,0.48242,-0.10431,0.74854,1.0225,-6.8828,-0.48682,-0.72656,-0.45508,0.064575,0.025284,0.14294,-0.56152,-0.70947,0.78027,-0.70117,3.3535,-0.13147,0.81592,0.027481,1.8828,-4.6406,-0.1134,-1.252,0.38696,0.5957,-0.56592,0.64697,-0.81104,-0.6748,0.74463,-0.69336,3.3477,0.88428,0.91162,0.22522,1.6514,-6.2695,-0.089355,-0.9458,-0.25293,0.63916,-0.58057,-0.027451,-0.77881]), KB = 0.27344;
const TIERS = [480, 640, 960], GTIERS = [640, 960, 1280]; // cạnh dài của hình gửi đi: ghép bằng bộ xử lý, ghép bằng card hình
const canvas = (w, h) => new OffscreenCanvas(w, h);
const ctx = (c) => c.getContext('2d', { willReadFrequently: true }); // giữ ảnh trong bộ nhớ thường, không qua card hình
const now = () => performance.now();
let opts = { bg: 'none' }, gen = 0, acked = -1, bgImg = null, bgKey = '', bgAt = '';
let seg = null, hasMask = false, dead = false;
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
let miniIm = null, raw = null, yuv = null; // miniIm: khung hiện tại thu nhỏ
/** Thu nhỏ khung camera về cỡ mô hình. Khung YUV của webcam thì tự lấy mẫu: nhanh gấp nhiều lần để trình duyệt đổi màu cả khung lớn */
async function shrinkFrame(img, vw, vh) {
  yuv = null;
  const f = img.format;
  if (typeof img.copyTo === 'function' && (f === 'I420' || f === 'NV12')) {
    try {
      const n2 = img.allocationSize(); if (!raw || raw.length < n2) raw = new Uint8Array(n2);
      const L = await img.copyTo(raw), r = img.visibleRect, w = r.width, h = r.height, cs = img.colorSpace || {}, full = cs.fullRange === true, hd = cs.matrix === 'bt709';
      const ys = full ? 1 : 1.1644, yo = full ? 0 : 16, cm = full ? 1 : 1.1384, rv = (hd ? 1.5748 : 1.402) * cm, gu = (hd ? 0.1873 : 0.3441) * cm, gv = (hd ? 0.4681 : 0.7141) * cm, bu = (hd ? 1.8556 : 1.772) * cm;
      miniIm ||= new ImageData(MW, MH); const q = miniIm.data, Y = L[0], U = L[1], V = L[2], dx = Math.max(1, (w / MW / 2) | 0), dy = Math.max(1, (h / MH / 2) | 0);
      for (let y = 0, i = 0; y < MH; y++) {
        const sy = ((y + 0.25) * h / MH) | 0, y0 = Y.offset + sy * Y.stride, y1 = Y.offset + Math.min(h - 1, sy + dy) * Y.stride, c0 = U.offset + (sy >> 1) * U.stride, c1 = V ? V.offset + (sy >> 1) * V.stride : 0;
        for (let x = 0; x < MW; x++, i += 4) {
          const sx2 = ((x + 0.25) * w / MW) | 0, xb = Math.min(w - 1, sx2 + dx), l = ((raw[y0 + sx2] + raw[y0 + xb] + raw[y1 + sx2] + raw[y1 + xb]) / 4 - yo) * ys, c = sx2 >> 1;
          const u = (V ? raw[c0 + c] : raw[c0 + c * 2]) - 128, v = (V ? raw[c1 + c] : raw[c0 + c * 2 + 1]) - 128;
          q[i] = l + rv * v; q[i + 1] = l - gu * u - gv * v; q[i + 2] = l + bu * u; q[i + 3] = 255;
        }
      }
      yuv = { w, h, Y, U, V, m: [ys, yo / 255, rv, gu, gv, bu] }; return;
    } catch { /* khung không cho đọc thẳng: dùng cách dưới */ }
  }
  nx.drawImage(img, 0, 0, MW, MH); miniIm = nx.getImageData(0, 0, MW, MH);
}
// ---------- tách người: chạy ở luồng thứ hai để hình không phải chờ ----------
function segment(px) {
  const inp = seg.i.data();
  for (let a = 0, b = 0; a < px.length; a += 4) { inp[b++] = px[a] / 255; inp[b++] = px[a + 1] / 255; inp[b++] = px[a + 2] / 255; }
  if (!seg.run.Infer()) throw new Error('infer');
  const f = seg.o.data(), HW = MW / 2, t0 = now(), keep = segAt && t0 - segAt < 150 ? 0.45 : 0;
  for (let y = 0, i = 0; y < MH; y++) for (let x = 0; x < MW; x++, i++) {
    let s = KB, a = ((y >> 1) * HW + (x >> 1)) * 16, k = ((y & 1) * 2 + (x & 1)) * 16;
    for (const e = a + 16; a < e;) s += f[a++] * KW[k++];
    const v = s > 7 ? 1 : s < -7 ? 0 : 1 / (1 + Math.exp(-s)), d = v - prob[i];
    prob[i] = keep && d < 0.3 && d > -0.3 ? v - d * keep : v; // rung nhẹ thì trộn với khung trước; người cử động thật thì theo ngay
  }
  segAt = t0;
}
let sw = null, swReady = false, swBusy = null, swDone = null, segPx = null, sent = null, tGen = 0; // segPx: điểm ảnh của khung mà viền hiện có được tách ra
const msk = new Float32Array(MW * MH); // viền đã dời theo khung đang vẽ
function openSeg() {
  sw = new Worker(self.location.href.replace(/[?#].*/, '') + '?seg'); sw.onerror = (e) => fail(e.message || 'seg');
  sw.onmessage = ({ data: d }) => {
    if (d.err) return fail(d.err); if (d.ready) { swReady = true; return; }
    if (d.g === tGen) { prob.set(d.m); segPx = sent; hasMask = true; } segCost = segCost ? segCost * 0.85 + d.ms * 0.15 : d.ms; swBusy = null; swDone?.(); swDone = null;
  };
}
function askSeg() { if (!swReady || swBusy) return; sent = miniIm.data.slice(); swBusy = new Promise((ok) => { swDone = ok; }); sw.postMessage({ px: sent, g: tGen }); }
/** Viền tách từ khung trước: tìm xem người đã dịch đi bao nhiêu rồi dời viền theo */
let mvx = 0, mvy = 0;
function align() {
  mvx = mvy = 0; const b = miniIm.data, a = segPx;
  if (a && a !== sent || a && swBusy) {
    let best = Infinity; const pts = [];
    for (let y = 10; y < MH - 6; y += 5) for (let x = 12; x < MW - 12; x += 4) { const i = y * MW + x; if (prob[i] > 0.5 || prob[i - 6] > 0.5 || prob[i + 6] > 0.5) pts.push(i); }
    const at = (dx, dy) => { let s = 0; for (let k = 0; k < pts.length; k++) { const i = pts[k] * 4, j = i + (dy * MW + dx) * 4; s += Math.abs(a[i + 1] - b[j + 1]) + Math.abs(a[i] - b[j]); } return s + (Math.abs(dx) + Math.abs(dy)) * pts.length * 0.15; };
    if (pts.length > 60) { for (let dy = -4; dy <= 4; dy += 2) for (let dx = -10; dx <= 10; dx += 2) { const e = at(dx, dy); if (e < best) { best = e; mvx = dx; mvy = dy; } } const cx = mvx, cy = mvy; for (let dy = cy - 1; dy <= cy + 1; dy++) for (let dx = cx - 1; dx <= cx + 1; dx++) { const e = at(dx, dy); if (e < best) { best = e; mvx = dx; mvy = dy; } } }
  }
  if (!mvx && !mvy) return msk.set(prob);
  for (let y = 0, i = 0; y < MH; y++) { const sy = Math.max(0, Math.min(MH - 1, y - mvy)) * MW; for (let x = 0; x < MW; x++, i++) msk[i] = prob[sy + Math.max(0, Math.min(MW - 1, x - mvx))]; }
}
function maskForCanvas() {
  const q = maskPx.data;
  for (let i = 0; i < msk.length; i++) { let t = (msk[i] - 0.36) / 0.34; t = t < 0 ? 0 : t > 1 ? 1 : t; q[i * 4 + 3] = t * t * (3 - 2 * t) * 255; }
  kx.putImageData(maskPx, 0, 0);
}
function size(vw, vh) {
  const k = Math.min(1, (gl ? GTIERS : TIERS)[tier] / Math.max(vw, vh)), w = Math.round(vw * k / 2) * 2, h = Math.round(vh * k / 2) * 2;
  if (w === W && h === H) return; W = w; H = h; bgAt = '';
  if (gl) { gl.canvas.width = w; gl.canvas.height = h; return; }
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
function blurBack(strong, from = src) {
  const w = strong ? 96 : 160, h = Math.max(2, Math.round(w * H / W)), s = shrink('b', w, h, from), im = s.x.getImageData(0, 0, w, h), p = im.data, a = new Float32Array(w * h * 4);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { // bỏ phần người ra trước, nếu không màu áo và da loang quanh viền
    const m = hasMask ? msk[Math.min(MH - 1, (y * MH / h) | 0) * MW + Math.min(MW - 1, (x * MW / w) | 0)] : 0, k = m > 0.3 ? 0.002 : m > 0.06 ? 0.15 : 1;
    a[i * 4] = p[i * 4] * k; a[i * 4 + 1] = p[i * 4 + 1] * k; a[i * 4 + 2] = p[i * 4 + 2] * k; a[i * 4 + 3] = k;
  }
  const r = hasMask ? (strong ? 4 : 2) : 5; boxBlur(a, w, h, 4, r); boxBlur(a, w, h, 4, r); boxBlur(a, w, h, 4, r);
  for (let i = 0; i < a.length; i += 4) { const k = 1 / a[i + 3]; p[i] = a[i] * k; p[i + 1] = a[i + 1] * k; p[i + 2] = a[i + 2] * k; p[i + 3] = 255; }
  if (gl) return im; s.x.putImageData(im, 0, 0); return s.c;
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
// ---------- ghép bằng WebGL ----------
const VS = `#version 300 es
in vec2 p; out vec2 u; void main(){ u = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }`;
const FS = (beauty) => `#version 300 es
precision highp float; in vec2 u; out vec4 o; uniform sampler2D v, g, b, cu, cv; uniform int mode, yuv; uniform float cm[6];
vec3 cam(vec2 p){ if(yuv==0) return texture(v,p).rgb; float y=(texture(v,p).r-cm[1])*cm[0]; vec2 c=(yuv==2?texture(cu,p).rg:vec2(texture(cu,p).r,texture(cv,p).r))-.50196; return clamp(vec3(y+cm[2]*c.y,y-cm[3]*c.x-cm[4]*c.y,y+cm[5]*c.x),0.,1.); }
uniform vec2 fit, px, bt; uniform vec3 be;
vec3 back(){ if(mode==2) return texture(b,(u-.5)*fit+.5).rgb; vec2 d=bt*.75; return (texture(b,u+d).rgb+texture(b,u-d).rgb+texture(b,u+vec2(d.x,-d.y)).rgb+texture(b,u+vec2(-d.x,d.y)).rgb)*.25; }
${beauty ? `float skin(vec3 c){ float cr=.5*c.r-.419*c.g-.081*c.b, cb=-.169*c.r-.331*c.g+.5*c.b; return smoothstep(.012,.045,cr)*(1.-smoothstep(.17,.23,cr))*smoothstep(-.26,-.18,cb)*(1.-smoothstep(-.004,.03,cb)); }
vec3 face(vec3 c){ float z=skin(texture(g,u).rgb); vec3 s=c; float t=1.;
  if(be.x>0.&&z>.02){ for(int i=0;i<10;i++){ float f=float(i), a=f*2.4; vec2 d=vec2(cos(a),sin(a))*sqrt((f+.5)/10.)*px; vec3 q=cam(u+d), e=q-c; float w=exp(-dot(e,e)*110.); s+=q*w; t+=w; } c=mix(c,s/t,be.x*z*.9); }
  c+=c*(1.-c)*be.y*(.35+.65*z)*1.25; return clamp(c*vec3(1.+.07*be.z,1.+.012*be.z,1.-.085*be.z)+vec3(.018*be.z*z,0.,0.),0.,1.); }` : 'vec3 face(vec3 c){ return c; }'}
void main(){
  if(mode==3){ o=vec4(back(),1.); return; }
  vec3 c=cam(u); if(mode==0){ o=vec4(face(c),1.); return; }
  vec2 G=vec2(${MW}.,${MH}.), t=2./G; float m=texture(g,u).a, lo=m, hi=m;
  for(int i=0;i<8;i++){ float a=float(i)*.7854, k=texture(g,u+vec2(cos(a),sin(a))*t).a; lo=min(lo,k); hi=max(hi,k); }
  vec3 c2=c; if(hi<.04) m=0.; else if(lo>.96) m=1.; else { // chỉ ở viền: tính lại theo màu thật của từng điểm
    vec2 p=u*G-.5; ivec2 q0=ivec2(floor(p+.5)); float s=0., w=1e-5; vec3 f=c*1e-4; float fw=1e-4; s=m*w;
    for(int y=-2;y<=2;y++) for(int x=-2;x<=2;x++){ ivec2 q=clamp(q0+ivec2(x,y),ivec2(0),ivec2(${MW - 1},${MH - 1})); vec4 k=texelFetch(g,q,0); vec2 d=vec2(q)-p; vec3 e=k.rgb-c; float gs=exp(-dot(d,d)*.35), a=gs*(.04+exp(-dot(e,e)*45.)); s+=k.a*a; w+=a; float z=gs*smoothstep(.85,1.,k.a); f+=k.rgb*z; fw+=z; }
    m=smoothstep(.36,.74,s/w); if(fw>.02) c2=mix(c,f/fw,(1.-m)*.75); } // điểm ở viền lẫn màu phòng thật: thay bằng màu người ở ngay trong
  o=vec4(mix(back(),m>0.?face(c2):c,m),1.);
}`;
let gl = null, glDead = false, P = {}, TX = {}, fences = [], gpu = 0, gAt = '';
function initGl() {
  try {
    const c = canvas(64, 36); gl = c.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, desynchronized: true, failIfMajorPerformanceCaveat: true }); if (!gl) return;
    c.addEventListener('webglcontextlost', (e) => { e.preventDefault(); dropGl(); });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    ['v', 'g', 'b', 'cu', 'cv'].forEach((k, i) => { TX[k] = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, TX[k]); for (const [a, b] of [['MIN_FILTER', 'LINEAR'], ['MAG_FILTER', 'LINEAR'], ['WRAP_S', 'CLAMP_TO_EDGE'], ['WRAP_T', 'CLAMP_TO_EDGE']]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${a}`], gl[b]); });
    prog(false);
  } catch (e) { console.warn('camfx gl', e); dropGl(); }
}
// card hình hỏng hoặc quá chậm: chuyển sang ghép bằng bộ xử lý, camera không tắt
function dropGl() { gl = null; glDead = true; fences = []; W = H = 0; bgAt = ''; tier = Math.min(tier, 1); top = Math.min(top, 1); cost = 0; since = now(); }
/** Chương trình vẽ. Bản làm đẹp được dựng ngầm: trong lúc chờ vẫn vẽ bằng bản thường, hình không khựng */
function prog(beauty) {
  let q = P[beauty]; if (q?.u) return q;
  if (!q) {
    const p = gl.createProgram(), sh = [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS(beauty)]].map(([t, c]) => { const x = gl.createShader(t); gl.shaderSource(x, c); gl.compileShader(x); gl.attachShader(p, x); return x; });
    gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); q = P[beauty] = { p, sh };
  }
  const ext = gl.getExtension('KHR_parallel_shader_compile'); if (ext && !gl.getProgramParameter(q.p, ext.COMPLETION_STATUS_KHR)) return null;
  if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) throw new Error(q.sh.map((x) => gl.getShaderInfoLog(x)).join() || 'link');
  const u = {}; for (const k of ['v', 'g', 'b', 'mode', 'fit', 'px', 'bt', 'be', 'cu', 'cv', 'yuv', 'cm']) u[k] = gl.getUniformLocation(q.p, k);
  gl.useProgram(q.p); ['v', 'g', 'b', 'cu', 'cv'].forEach((k, i) => gl.uniform1i(u[k], i)); q.u = u; return q;
}
const put = (i, src, w, h) => { gl.activeTexture(gl.TEXTURE0 + i); if (w) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, src); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
// webcam gửi màu dạng YUV: đưa thẳng các lớp lên card hình, đổi màu ở đó cho nhanh
const texSize = {}; let bsz = [0, 0];
function plane(i, l, w, h, two) {
  gl.activeTexture(gl.TEXTURE0 + i); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, two ? l.stride >> 1 : l.stride);
  const f = two ? gl.RG : gl.RED, k = `${w}x${h}${two}`; if (texSize[i] !== k) { gl.texImage2D(gl.TEXTURE_2D, 0, two ? gl.RG8 : gl.R8, w, h, 0, f, gl.UNSIGNED_BYTE, null); texSize[i] = k; }
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, f, gl.UNSIGNED_BYTE, raw, l.offset); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
}
function putCam(img) {
  if (!yuv) { texSize[0] = ''; put(0, img); return 0; }
  const cw = (yuv.w + 1) >> 1, ch = (yuv.h + 1) >> 1; plane(0, yuv.Y, yuv.w, yuv.h, false); plane(3, yuv.U, cw, ch, !yuv.V); if (yuv.V) plane(4, yuv.V, cw, ch, false); return yuv.V ? 1 : 2;
}
const gpuBusy = () => { // card hình còn nợ ba khung thì bỏ khung này, không để dồn lại thành độ trễ
  while (fences.length && (gl.clientWaitSync(fences[0].f, 0, 0) !== gl.TIMEOUT_EXPIRED || now() - fences[0].t > 1500)) gl.deleteSync(fences.shift().f);
  const full = fences.length >= 3; gpu = gpu * 0.96 + (full ? 4 : 0); return full; // gpu: phần trăm khung phải bỏ
};
function drawGl(img) {
  const bg = opts.bg || 'none', blur = bg === 'blur1' || bg === 'blur2', mode = bg === 'none' ? 0 : !hasMask || (!blur && bgKey !== bg) ? 3 : blur ? 1 : 2, want = beautyOn(), pr = prog(want) || (want && prog(false)); if (!pr) return null; const { p, u } = pr, right = !want || pr === P.true; drawn++;
  if (bg !== 'none' || beautyOn()) { const q = miniIm.data; for (let i = 0, k = 3; i < msk.length; i++, k += 4) q[k] = msk[i] * 255; put(1, miniIm); }
  const kind = mode !== 3 ? putCam(img) : 0;
  let fit = [1, 1];
  if (mode === 3 || (mode === 1 && (gAt !== bg || drawn % 3 === 0))) { for (let k = 3, q = miniIm.data; k < q.length; k += 4) q[k] = 255; nx.putImageData(miniIm, 0, 0); const im = blurBack(mode === 3 || bg === 'blur2', mini); put(2, im); bsz = [1 / im.width, 1 / im.height]; gAt = mode === 1 ? bg : ''; }
  else if (mode === 2) { if (gAt !== bgKey) { put(2, bgImg); gAt = bgKey; } const a = (W / H) / (bgImg.width / bgImg.height); fit = [Math.min(1, a), Math.min(1, 1 / a)]; }
  const r0 = Math.min(W, H) * 0.0125; gl.viewport(0, 0, W, H); gl.useProgram(p); gl.uniform1i(u.mode, mode); gl.uniform1i(u.yuv, kind); if (kind) gl.uniform1fv(u.cm, yuv.m); gl.uniform2f(u.fit, ...fit); gl.uniform2f(u.bt, ...bsz); gl.uniform2f(u.px, r0 / W, r0 / H);
  gl.uniform3f(u.be, opts.smooth / 100, opts.bright / 100, opts.warm / 100); gl.drawArrays(gl.TRIANGLES, 0, 3);
  fences.push({ f: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0), t: now() }); gl.flush(); return mode !== 3 && right;
}
function draw() {
  const bg = opts.bg || 'none', blur = bg === 'blur1' || bg === 'blur2', px = beautyOn() ? beautify() : null; drawn++;
  if (bg === 'none') { if (px) ox.putImageData(px, 0, 0); else ox.drawImage(src, 0, 0); return true; }
  if (!hasMask || (!blur && bgKey !== bg)) { ox.drawImage(blurBack(true), 0, 0, W, H); return false; } // chưa sẵn sàng: làm mờ toàn khung, không để lộ phòng thật
  maskForCanvas(); if (px) mx.putImageData(px, 0, 0); else { mx.globalCompositeOperation = 'copy'; mx.drawImage(src, 0, 0); }
  mx.globalCompositeOperation = 'destination-in'; mx.drawImage(mask, 0, 0, W, H); mx.globalCompositeOperation = 'source-over';
  if (blur) ox.drawImage(blurBack(bg === 'blur2'), 0, 0, W, H);
  else {
    if (bgAt !== bgKey) { const k = Math.max(W / bgImg.width, H / bgImg.height), w = bgImg.width * k, h = bgImg.height * k; bx.drawImage(bgImg, (W - w) / 2, (H - h) / 2, w, h); bgAt = bgKey; }
    ox.drawImage(back, 0, 0);
  }
  ox.drawImage(man, 0, 0); return true;
}
async function loadBg(key, url) {
  try { const i = await createImageBitmap(await (await fetch(url)).blob()); if (opts.bg !== key) return i.close(); bgImg?.close(); bgImg = i; bgKey = key; bgAt = gAt = ''; }
  catch (e) { if (opts.bg === key) fail(e); }
}
/** Xử lý một khung; trả khung vẽ có hình mới, hoặc null */
async function frame(img, vw, vh) {
  if (!isOn()) return null;
  if (!gl && !glDead) initGl();
  if (gl && gpuBusy()) return null;
  const t = now(), g = gen, bg = opts.bg !== 'none';
  if (bg || gl) await shrinkFrame(img, vw, vh);
  size(vw, vh); if (!gl) sx.drawImage(img, 0, 0, W, H);
  if (bg) {
    if (!sw) openSeg(); // đang dựng mô hình: khung vẫn chảy, hình mờ toàn phần
    askSeg(); if (swBusy && segCost < 13) await Promise.race([swBusy, new Promise((k) => setTimeout(k, 12))]); // máy đủ nhanh: viền khớp đúng từng khung
    if (hasMask) align();
  }
  let ok; const cv = gl ? gl.canvas : null;
  if (gl) { try { ok = drawGl(img); if (ok === null) return null; } catch (e) { console.warn('camfx gl', e); dropGl(); return null; } } else ok = draw();
  const ms = now() - t; adapt(ms); freeAt = now() + (ms > 25 ? Math.min(60, ms * 0.25) : 0); // máy chậm: chừa thời gian cho phần còn lại của máy
  if (ok && acked !== g) { acked = g; postMessage({ k: 'ready', gen: g }); }
  return cv || out;
}
function adapt(ms) {
  if (++n < 8) { gpu = 0; return; } // vài khung đầu còn đang dựng
  cost = cost ? cost * 0.9 + ms * 0.1 : ms;
  if (now() - since < 2000) return;
  if (gl) { // độ nét chỉ phụ thuộc card hình; bộ xử lý chậm thì giảm một nấc cho việc nén hình nhẹ đi
    if (gpu > 80 && tier === 0) return dropGl();
    if (gpu > (tier > 1 ? 35 : 62) && tier > 0 || ((cost > 45 || segCost > 45) && tier > 1) || (cost > 100 && tier > 0)) { tier--; top = tier; gpu = cost = 0; since = now(); }
    else if (gpu < (tier ? 10 : 25) && cost < 28 && (segCost < 25 || tier < 1) && tier < most && (tier < top || now() - since > 20000)) { tier++; top = Math.max(top, tier); since = now(); }
  } else if (cost > 30 && tier > 0) { tier--; top = tier; cost = 0; since = now(); } // máy yếu: hạ độ nét, nửa phút sau mới thử nâng lại
  else if (cost < 11 && (tier < top || (tier < Math.min(1, most) && now() - since > 30000))) { tier++; top = Math.max(top, tier); cost = 0; since = now(); }
  if (tier === 0 && cost > 1200) { slowAt ||= now(); if (now() - slowAt > 20000) fail(`slow ${Math.round(cost)}ms`); } else slowAt = 0; // chậm nhất thời thì chịu ít hình, không tắt camera của người dùng
}
function fail(e) { if (dead) return; dead = true; postMessage({ k: 'fail', why: String(e?.message || e) }); }
if (!SEG) setInterval(() => postMessage({ k: 'stat', drawn, ms: Math.round(cost), seg: Math.round(segCost * 10) / 10, W, H, hasMask, tier, gl: !!gl, gpu: Math.round(gpu) }), 1000);

// Chrome, Edge trên máy tính: khung hình đi thẳng camera -> luồng này -> người xem, trang chính không chạm vào
async function pipe(readable, writable) {
  const rd = readable.getReader(), wr = writable.getWriter(); let owed = 0; // owed: khung đã đưa đi mà nơi nhận chưa lấy; dồn quá một khung là thành độ trễ
  for (;;) {
    const { value: f, done } = await rd.read(); if (done || dead) { f?.close(); break; }
    if (owed > 1) gpu = gpu * 0.96 + 4; // đầu ra không kịp lấy cũng tính là quá tải
    if (owed > 1 || now() < freeAt) { f.close(); continue; }
    let o = null;
    try { const c = await frame(f, f.displayWidth, f.displayHeight); if (c) o = new VideoFrame(c, { timestamp: f.timestamp, alpha: 'discard' }); } finally { f.close(); }
    if (o) { owed++; wr.write(o).then(() => { owed--; }, fail); }
  }
}
if (SEG) {
  initSeg().then(() => postMessage({ ready: 1 }), (e) => postMessage({ err: String(e?.message || e) }));
  onmessage = ({ data: d }) => { try { if (d.g !== tGen) { tGen = d.g; segAt = 0; } const t = now(); segment(d.px); postMessage({ m: prob, g: d.g, ms: now() - t }); } catch (e) { postMessage({ err: String(e?.message || e) }); } };
} else onmessage = async ({ data: d }) => {
  try {
    if (d.k === 'init') { top = most = d.top; tier = top; if (d.readable) pipe(d.readable, d.writable).catch(fail); }
    else if (d.k === 'opts') { if (opts.bg === 'none') { hasMask = false; tGen++; } opts = d.opts; gen = d.gen; if (d.url) { bgKey = ''; loadBg(opts.bg, d.url); } }
    else if (d.k === 'frame') { // các trình duyệt khác: trang chính gửi ảnh, nhận lại ảnh
      let b = null; try { if (!dead) b = (await frame(d.b, d.b.width, d.b.height))?.transferToImageBitmap() || null; } finally { d.b.close(); }
      postMessage({ k: 'frame', b, wait: Math.max(0, freeAt - now()) }, b ? [b] : []);
    }
  } catch (e) { fail(e); }
};
