/* Phông nền ảo và làm đẹp khuôn mặt. Mọi thứ chạy ngay trên máy người dùng, hình camera không gửi lên máy chủ để xử lý.
   Tách người: MediaPipe Selfie Segmentation (Apache-2.0). Ghép hình và làm đẹp: WebGL2. */
(() => {
  'use strict';
  const LIB = '/vendor/selfie/';
  const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;
  const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;`;
  // mặt nạ người được trộn với khung trước để viền không rung
  const F_MASK = `${HEAD} uniform sampler2D t; uniform float a, flip; void main(){ o = vec4(vec3(texture(t, vec2(uv.x, mix(uv.y, 1. - uv.y, flip))).a), a); }`;
  // nền để làm mờ: bỏ phần người ra trước, nếu không màu áo và da sẽ loang quanh viền
  const F_DOWN = `${HEAD} uniform sampler2D v, m; void main(){ float k = 1. - smoothstep(.08, .5, texture(m, uv).r); k = max(k, .004); o = vec4(texture(v, uv).rgb * k, k); }`;
  const F_BLUR = `${HEAD} uniform sampler2D t; uniform vec2 d; void main(){ vec4 c = texture(t, uv) * .227; c += (texture(t, uv + d * 1.385) + texture(t, uv - d * 1.385)) * .316; c += (texture(t, uv + d * 3.231) + texture(t, uv - d * 3.231)) * .0705; o = c; }`;
  const F_OUT = `${HEAD}
uniform sampler2D v, m, b; uniform vec2 px, fit; uniform int mode; uniform float smo, bri, war;
float skin(vec3 c){ float cr = dot(c, vec3(.5, -.419, -.081)), cb = dot(c, vec3(-.169, -.331, .5));
  return smoothstep(.012, .045, cr) * (1. - smoothstep(.17, .23, cr)) * smoothstep(-.26, -.18, cb) * (1. - smoothstep(-.004, .03, cb)); }
void main(){
  vec3 c = texture(v, uv).rgb, raw = c; float s = skin(c);
  if (smo > 0.) { vec3 acc = c; float w = 1.;
    for (int i = 1; i <= 24; i++) { float a = float(i) * 2.39996, r = sqrt(float(i) / 24.); vec3 q = texture(v, uv + px * r * vec2(cos(a), sin(a))).rgb; vec3 e = q - c; float k = exp(-dot(e, e) * 130.); acc += q * k; w += k; }
    vec3 f = acc / w; c = mix(c, f + (c - f) * .18, s * smo); }
  float light = bri * (.35 + .65 * s); c += c * (1. - c) * light * 1.25;
  c *= vec3(1. + .07 * war, 1. + .012 * war, 1. - .085 * war); c.r += .018 * war * s;
  if (mode > 0) { float k = smoothstep(.38, .72, texture(m, uv).r); vec3 g;
    if (mode == 1) { vec4 q = texture(b, uv); g = q.rgb / max(q.a, .001); } else g = texture(b, (uv - .5) * fit + .5).rgb;
    c = mix(g, c, k); }
  o = vec4(clamp(c, 0., 1.), 1.); }`;

  let libReady = null;
  const loadLib = () => (libReady ||= new Promise((ok, no) => {
    if (window.SelfieSegmentation) return ok();
    const s = document.createElement('script'); s.src = `${LIB}selfie_segmentation.js`; s.onload = ok;
    s.onerror = () => { libReady = null; s.remove(); no(new Error('segmentation')); }; document.head.append(s);
  }));
  const loadImg = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  let can; // dò một lần rồi trả lại ngay: trình duyệt chỉ cho khoảng 16 khung đồ hoạ, dò nhiều lần sẽ làm mất khung của camera
  const supported = () => {
    if (can !== undefined) return can;
    try { const c = document.createElement('canvas'), g = c.captureStream && c.getContext('webgl2'); can = !!g; g?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { can = false; }
    return can;
  };
  const needs = (o) => !!o && ((o.bg && o.bg !== 'none') || o.smooth > 0 || o.bright > 0 || o.warm > 0);

  /** Một đường ống: track camera gốc -> khung vẽ -> track mới để gửi đi */
  function create({ onFail, onReady, maxSide = 1280 } = {}) {
    const canvas = document.createElement('canvas'), video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.setAttribute('playsinline', '');
    let gl, P = {}, T = {}, F = {}, W = 0, H = 0, opts = {}, seg = null, segOk = false, ticker = null, busy = false, dead = false, hasMask = false;
    let bgKey = '', bgSize = [16, 9], cost = 0, skip = 0, out = null, drawn = 0, lastSeg = 0, load = 0, segJob = null, sync = 0;

    function prog(fs) {
      const mk = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
      const p = gl.createProgram(); gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, fs)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
      return { p, u };
    }
    function tex() { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; }
    function fbo(w, h) { const t = tex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; }
    function initGl() {
      gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
      if (!gl) throw new Error('webgl2');
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('context'); });
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      P = { mask: prog(F_MASK), down: prog(F_DOWN), blur: prog(F_BLUR), out: prog(F_OUT) };
      T = { v: tex(), m: tex(), b: tex() }; F.mask = fbo(256, 144);
    }
    function size() {
      const vw = video.videoWidth, vh = video.videoHeight, k = Math.min(1, maxSide / Math.max(vw, vh)), w = Math.round(vw * k / 2) * 2, h = Math.round(vh * k / 2) * 2;
      if (w === W && h === H) return; W = canvas.width = w; H = canvas.height = h;
      for (const k2 of ['a', 'b']) { if (F[k2]) { gl.deleteFramebuffer(F[k2].f); gl.deleteTexture(F[k2].t); } F[k2] = fbo(Math.max(2, w >> 2), Math.max(2, h >> 2)); }
    }
    const use = (p, target, w, h, binds) => {
      gl.useProgram(p.p); gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, w, h);
      let i = 0; for (const [name, t] of Object.entries(binds)) { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); if (p.u[name]) gl.uniform1i(p.u[name], i); i++; }
    };
    const tri = () => gl.drawArrays(gl.TRIANGLES, 0, 3);
    const upload = (t, src, flip = true) => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, flip); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };

    function takeMask(mask) {
      upload(T.m, mask);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      use(P.mask, F.mask.f, F.mask.w, F.mask.h, { t: T.m }); gl.uniform1f(P.mask.u.a, hasMask ? 0.7 : 1); gl.uniform1f(P.mask.u.flip, window.ImageBitmap && mask instanceof ImageBitmap ? 1 : 0); tri(); gl.disable(gl.BLEND);
      hasMask = true;
    }
    function draw() {
      size(); upload(T.v, video);
      const bg = opts.bg || 'none', blur = bg === 'blur1' || bg === 'blur2';
      const mode = bg === 'none' ? 0 : blur || !hasMask || bgKey !== bg ? 1 : 2; // chưa sẵn sàng: làm mờ toàn khung, không để lộ phòng thật
      if (mode === 1) {
        use(P.down, F.a.f, F.a.w, F.a.h, { v: T.v, m: F.mask.t }); tri();
        const n = bg === 'blur1' ? 2 : 5; let a = F.a, b = F.b;
        for (let i = 0; i < n; i++) for (const d of [[1, 0], [0, 1]]) { use(P.blur, b.f, b.w, b.h, { t: a.t }); gl.uniform2f(P.blur.u.d, d[0] * (1 + i * .7) / a.w, d[1] * (1 + i * .7) / a.h); tri(); [a, b] = [b, a]; }
      }
      use(P.out, null, W, H, { v: T.v, m: F.mask.t, b: mode === 1 ? F.a.t : T.b });
      const u = P.out.u, r = Math.min(W, H) * .0125, ar = (W / H) / (bgSize[0] / bgSize[1]);
      gl.uniform2f(u.px, r / W, r / H); gl.uniform2f(u.fit, Math.min(1, ar), Math.min(1, 1 / ar)); gl.uniform1i(u.mode, mode);
      gl.uniform1f(u.smo, (opts.smooth || 0) / 100); gl.uniform1f(u.bri, (opts.bright || 0) / 100); gl.uniform1f(u.war, (opts.warm || 0) / 100);
      tri(); drawn++;
      if (drawn === 1) onReady?.();
    }
    async function tick() {
      if (busy || dead || video.readyState < 2 || !video.videoWidth) return;
      busy = true;
      try {
        const wantSeg = segOk && opts.bg && opts.bg !== 'none';
        if (wantSeg && skip <= 0) {
          if (!segJob) {
            const t = performance.now();
            segJob = seg.send({ image: video }).then(() => { const ms = Math.min(200, performance.now() - t); cost = cost ? cost * .9 + ms * .1 : Math.min(ms, 30); skip = cost > 70 ? 2 : cost > 38 ? 1 : 0; lastSeg = cost; }).finally(() => { segJob = null; });
            sync = performance.now() - t; segJob.catch((e) => fail(e));
          }
          await Promise.race([segJob, new Promise((ok) => setTimeout(ok, 70))]); // máy bận: vẽ tiếp bằng mặt nạ cũ, hình không khựng
          if (dead) return;
        } else skip--;
        const d0 = performance.now(); draw(); sync += performance.now() - d0;
      } catch (e) { fail(e); } finally { busy = false; }
    }
    function fail(e) { if (dead) return; console.warn('camfx', e); stop(); onFail?.(e); }

    // xong khung này mới hẹn khung sau, luôn nghỉ ít nhất bằng nửa thời gian vừa dùng: máy yếu thì hình thưa đi chứ giao diện không đơ
    async function beat(next) {
      const t = performance.now(); sync = 0; await tick(); const used = performance.now() - t; // sync: phần thật sự chiếm giao diện
      load = load ? load * .95 + Math.min(sync, 500) * .05 : 20;
      if (load > 240 && drawn > 40) return fail(new Error(`slow ${Math.round(load)}ms`));
      if (!dead) next(Math.max(33 - used, sync / 2, 4));
    }
    // đồng hồ chạy trong worker: khi chuyển sang thẻ khác, trình duyệt làm chậm trang nhưng hình vẫn phải chạy
    function startClock() {
      try {
        const url = URL.createObjectURL(new Blob(['onmessage=(e)=>setTimeout(()=>postMessage(0),e.data)'], { type: 'text/javascript' }));
        const w = ticker = new Worker(url); w.onmessage = () => beat((ms) => w.postMessage(ms)); w.postMessage(0);
      } catch { let i = 0; const next = (ms) => { i = setTimeout(() => beat(next), ms); }; ticker = { terminate: () => clearTimeout(i) }; next(0); }
    }
    async function ensureSeg() {
      if (seg) return;
      await loadLib(); if (dead) return;
      const s = new window.SelfieSegmentation({ locateFile: (f) => LIB + f });
      s.setOptions({ modelSelection: 1, selfieMode: false });
      s.onResults((r) => { if (!dead) takeMask(r.segmentationMask); });
      seg = s; await s.initialize(); if (dead) return s.close?.(); segOk = true;
    }
    async function set(o) {
      opts = { ...o };
      const bg = opts.bg || 'none';
      if (bg === 'none') return;
      const img = bg.startsWith('blur') ? null : loadImg(bg === 'custom' ? opts.custom : `/bg/${bg}.jpg`);
      await Promise.all([ensureSeg(), img]);
      if (img && !dead && opts.bg === bg) { const i = await img; bgSize = [i.naturalWidth, i.naturalHeight]; upload(T.b, i); bgKey = bg; }
    }
    async function start(track, o) {
      initGl();
      video.srcObject = new MediaStream([track]); await video.play().catch(() => {});
      for (let i = 0; i < 60 && !video.videoWidth; i++) await new Promise((r) => setTimeout(r, 50));
      if (!video.videoWidth) throw new Error('no video');
      opts = { ...o }; size(); draw();
      out = canvas.captureStream(30).getVideoTracks()[0]; out.contentHint = 'motion';
      startClock(); await set(o);
      if (o.bg && o.bg !== 'none') for (let i = 0; i < 300 && !hasMask && !dead; i++) await new Promise((ok) => setTimeout(ok, 50)); // chờ tách được người lần đầu
      if (dead || (o.bg && o.bg !== 'none' && !hasMask)) throw new Error('segmentation not ready');
      return out;
    }
    function stop() {
      if (dead) return; dead = true; ticker?.terminate(); out?.stop(); video.srcObject = null;
      try { seg?.close(); } catch { /* */ }
      try { gl?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* */ }
    }
    return { start, set, stop, get track() { return out; }, canvas, get stats() { return { drawn, ms: Math.round(lastSeg), load: Math.round(load), W, H, hasMask, skip }; }, get dead() { return dead; } };
  }
  window.PMCam = { create, needs, supported, BGS: ['office', 'meeting', 'cafe', 'library', 'living', 'garden'] };
})();
