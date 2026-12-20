/* Phông nền ảo và làm đẹp khuôn mặt. Mọi thứ chạy ngay trên máy người dùng, hình camera không gửi lên máy chủ để xử lý.
   Trang chính chỉ chuyển khung hình; tách người và ghép hình nằm ở camfx-worker.js (luồng riêng). */
(() => {
  'use strict';
  const WORKER = '/camfx-worker.js?v=13';
  let can;
  const supported = () => (can ??= typeof Worker === 'function' && typeof OffscreenCanvas === 'function' && typeof createImageBitmap === 'function' && 'captureStream' in HTMLCanvasElement.prototype);
  const needs = (o) => !!o && ((o.bg && o.bg !== 'none') || o.smooth > 0 || o.bright > 0 || o.warm > 0);

  /** Một đường ống: track camera gốc -> luồng riêng -> track mới để gửi đi */
  function create({ onFail, mobile = false, direct = !mobile } = {}) {
    const w = new Worker(WORKER);
    let dead = false, out = null, gen = 0, sentBg = '', stats = { drawn: 0 }, waits = [], video = null, dog = 0, inTrack = null;
    const stop = () => {
      if (dead) return; dead = true; clearInterval(dog); w.terminate(); out?.stop(); inTrack?.stop(); if (video) video.srcObject = null;
      for (const x of waits.splice(0)) x.no(new Error('stopped'));
    };
    const fail = (e) => { if (dead) return; console.warn('camfx', e); const ws = waits.splice(0); stop(); for (const x of ws) x.no(new Error(String(e))); onFail?.(e); };
    w.onerror = (e) => fail(e.message || 'worker');

    function feedByPage(track) { // Safari, Firefox, điện thoại
      const canvas = document.createElement('canvas'), cx = canvas.getContext('bitmaprenderer'); canvas.width = 640; canvas.height = 360;
      video = document.createElement('video'); video.muted = true; video.playsInline = true; video.srcObject = new MediaStream([track]); video.play().catch(() => {});
      out = canvas.captureStream(30).getVideoTracks()[0];
      const send = async () => {
        if (dead) return;
        if (video.readyState < 2 || !video.videoWidth) return setTimeout(send, 60);
        try {
          const k = Math.min(1, (mobile ? 960 : 1280) / Math.max(video.videoWidth, video.videoHeight));
          const b = await (k < 1 ? createImageBitmap(video, { resizeWidth: Math.round(video.videoWidth * k), resizeHeight: Math.round(video.videoHeight * k) }) : createImageBitmap(video));
          if (dead) return b.close(); w.postMessage({ k: 'frame', b }, [b]);
        } catch { setTimeout(send, 200); }
      };
      // nhịp do luồng riêng báo về, nên chuyển sang thẻ khác hình vẫn chạy
      send(); return (d) => { if (d.b) { if (canvas.width !== d.b.width || canvas.height !== d.b.height) { canvas.width = d.b.width; canvas.height = d.b.height; } cx.transferFromImageBitmap(d.b); } setTimeout(send, d.b ? Math.max(d.wait, 4) : 60); };
    }

    let gotFrame = null;
    function start(track, o) {
      if (direct && window.MediaStreamTrackProcessor && window.MediaStreamTrackGenerator) {
        inTrack = track.clone(); const p = new MediaStreamTrackProcessor({ track: inTrack, maxBufferSize: 1 }); out = new MediaStreamTrackGenerator({ kind: 'video' });
        w.postMessage({ k: 'init', top: 2, readable: p.readable, writable: out.writable }, [p.readable, out.writable]);
      } else { w.postMessage({ k: 'init', top: mobile ? 1 : 2 }); gotFrame = feedByPage(track); }
      // luồng riêng im lặng quá lâu là đã kẹt: bỏ hẳn nó, trang họp không bị ảnh hưởng
      let beat = performance.now(); seen = () => { beat = performance.now(); }; dog = setInterval(() => { if (performance.now() - beat > 25000 && document.visibilityState === 'visible') fail('stalled'); }, 3000);
      return set(o).then(() => out);
    }
    let seen = () => {};
    /** Đổi hiệu ứng; xong khi khung đầu tiên với lựa chọn mới đã vẽ đúng */
    function set(o) {
      if (dead) return Promise.reject(new Error('stopped'));
      const bg = o.bg || 'none', img = bg !== 'none' && !bg.startsWith('blur'), g = ++gen;
      const url = img && sentBg !== bg ? (bg === 'custom' ? o.custom : `/bg/${bg}.jpg`) : ''; sentBg = img ? bg : '';
      w.postMessage({ k: 'opts', gen: g, url, opts: { bg, smooth: +o.smooth || 0, bright: +o.bright || 0, warm: +o.warm || 0 } });
      if (!needs(o)) return Promise.resolve();
      return new Promise((ok, no) => { const x = { g, ok, no: (e) => { clearTimeout(x.t); no(e); } }; x.t = setTimeout(() => fail('timeout'), 40000); waits.push(x); });
    }
    w.onmessage = ({ data: d }) => {
      if (dead) return; seen();
      if (d.k === 'ready') waits = waits.filter((x) => { if (x.g > d.gen) return true; clearTimeout(x.t); x.ok(); return false; });
      else if (d.k === 'frame') gotFrame?.(d); else if (d.k === 'stat') stats = d; else if (d.k === 'fail') fail(d.why);
    };
    return { start, set, stop, get track() { return out; }, get stats() { return { ...stats, direct: !video }; }, get dead() { return dead; } };
  }
  window.PMCam = { create, needs, supported, BGS: ['office', 'meeting', 'cafe', 'library', 'living', 'garden'] };
})();
