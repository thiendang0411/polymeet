// Cảnh 3D của PolyMeet (Three.js).
// hero(canvas):     thấu kính ngôn ngữ ở trang giới thiệu: sóng giọng nói đi vào, tách thành ba thứ tiếng
// backdrop(canvas): nền sứ trắng dập nổi cho phòng họp và trang quản trị, chỉ vẽ một khung hình nên không tốn máy
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const ORANGE = 0xff7a14, WHITE = 0xf5f6f8;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

function makeRenderer(canvas, maxRatio) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  r.setPixelRatio(Math.min(devicePixelRatio || 1, maxRatio));
  r.toneMapping = THREE.NeutralToneMapping; r.toneMappingExposure = 1.04;
  return r;
}
function studio(renderer, scene, strength) {
  const pm = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
  scene.environment = pm.fromScene(room, 0.04).texture; scene.environmentIntensity = strength;
  room.dispose(); pm.dispose();
}

/** Sợi sóng: ống mảnh, hình dạng tính lại theo thời gian */
class Strand {
  constructor(path, { n = 110, radius = 0.02, material }) {
    this.path = path; this.n = n; this.radius = radius; this.k = 6;
    const g = this.geo = new THREE.BufferGeometry(), idx = [];
    this.pos = new Float32Array(n * this.k * 3); this.nor = new Float32Array(n * this.k * 3);
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < this.k; j++) { const a = i * this.k + j, b = i * this.k + (j + 1) % this.k; idx.push(a, a + this.k, b, b, a + this.k, b + this.k); }
    g.setIndex(idx); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3));
    this.mesh = new THREE.Mesh(g, material); this.mesh.frustumCulled = false; this.v = new THREE.Vector3();
  }
  update(t) {
    for (let i = 0; i < this.n; i++) {
      const u = i / (this.n - 1), p = this.path(u, t, this.v), taper = this.radius * Math.min(1, u * 12, (1 - u) * 12 + 0.25);
      for (let j = 0; j < this.k; j++) {
        const a = (j / this.k) * Math.PI * 2, y = Math.cos(a), z = Math.sin(a), q = (i * this.k + j) * 3;
        this.pos[q] = p.x; this.pos[q + 1] = p.y + y * taper; this.pos[q + 2] = p.z + z * taper; this.nor[q + 1] = y; this.nor[q + 2] = z;
      }
    }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.normal.needsUpdate = true;
  }
}

/** Mặt bảng: vẽ chữ lên canvas rồi dán lên tấm sứ */
function faceTexture({ lang, text, own }) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 440; const g = c.getContext('2d');
  const font = "'Be Vietnam Pro', 'Segoe UI', 'Hiragino Sans', 'Noto Sans JP', sans-serif";
  g.clearRect(0, 0, 1024, 440); g.fillStyle = own ? '#ff7a14' : '#c9ccd2'; g.beginPath(); g.arc(92, 110, 17, 0, 7); g.fill();
  g.fillStyle = '#62666e'; g.font = `500 46px ${font}`; g.textBaseline = 'middle'; g.fillText(lang, 132, 112);
  g.fillStyle = '#25272b'; let s = 104; do { g.font = `600 ${s}px ${font}`; s -= 4; } while (g.measureText(text).width > 860 && s > 40);
  g.fillText(text, 74, 278);
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; return tx;
}

export async function hero(canvas) {
  await Promise.race([Promise.all([500, 600].map((w) => document.fonts.load(`${w} 40px 'Be Vietnam Pro'`, 'Chào ạ'))), new Promise((r) => setTimeout(r, 1500))]).catch(() => {});
  const small = innerWidth < 760;
  const renderer = makeRenderer(canvas, small ? 1.5 : 1.75);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene(); scene.background = new THREE.Color(WHITE);
  studio(renderer, scene, 0.5);
  const cam = new THREE.PerspectiveCamera(28, 1, 0.1, 60);
  const key = new THREE.DirectionalLight(0xfff6ee, 2.3); key.position.set(-4, 7, 6); key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 9; key.shadow.bias = -0.0006; Object.assign(key.shadow.camera, { left: -7, right: 7, top: 6, bottom: -6, near: 1, far: 24 });
  scene.add(key, new THREE.HemisphereLight(0xffffff, 0xe6e8ee, 0.7));

  // tường sứ phía sau đón bóng đổ
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 40), new THREE.MeshStandardMaterial({ color: 0xf3f4f7, roughness: 0.95 }));
  wall.position.z = -0.95; wall.receiveShadow = true; scene.add(wall);

  const world = new THREE.Group(); scene.add(world);

  // ---------- thấu kính: kính dày trong vành nhôm ----------
  const lens = new THREE.Group(); world.add(lens);
  const prof = []; const R = 1.28;
  for (let i = 0; i <= 26; i++) { const a = i / 26; prof.push(new THREE.Vector2(R * a, 0.34 * (1 - a * a) + 0.05)); }
  for (let i = 26; i >= 0; i--) { const a = i / 26; prof.push(new THREE.Vector2(R * a, -0.34 * (1 - a * a) - 0.05)); }
  const glass = new THREE.Mesh(new THREE.LatheGeometry(prof, small ? 64 : 112), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.03, transmission: 1, thickness: 1.1, ior: 1.42, dispersion: small ? 0 : 2.2, attenuationColor: new THREE.Color(0xffd2ac), attenuationDistance: 3.2, specularIntensity: 1, envMapIntensity: 1 }));
  glass.rotation.z = Math.PI / 2; lens.add(glass);
  const alu = new THREE.MeshPhysicalMaterial({ color: 0xe9ebef, metalness: 0.92, roughness: 0.26, clearcoat: 0.5, clearcoatRoughness: 0.2 });
  const ringProf = [[R - 0.02, -0.15], [R + 0.1, -0.17], [R + 0.17, -0.11], [R + 0.17, 0.11], [R + 0.1, 0.17], [R - 0.02, 0.15], [R - 0.02, -0.15]].map(([x, y]) => new THREE.Vector2(x, y));
  const ring = new THREE.Mesh(new THREE.LatheGeometry(ringProf, 128), alu); ring.rotation.z = Math.PI / 2; ring.castShadow = true; lens.add(ring);
  const led = new THREE.Mesh(new THREE.TorusGeometry(R + 0.135, 0.014, 8, 128), new THREE.MeshBasicMaterial({ color: ORANGE })); led.rotation.y = Math.PI / 2; led.position.x = -0.135; lens.add(led);
  lens.rotation.y = 0.62;

  // ---------- sóng giọng nói ----------
  const silk = new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.5, emissive: ORANGE, emissiveIntensity: 0.42 });
  const strands = [], add = (path, o) => { const s = new Strand(path, { material: silk, ...o }); s.mesh.castShadow = true; world.add(s.mesh); strands.push(s); };
  const talk = (x, t) => 0.5 + 0.5 * Math.sin(x * 1.7 - t * 0.9) * Math.sin(x * 0.6 + t * 0.35);
  const LEFT = -2.15;
  for (let i = 0; i < 9; i++) {
    const o = (i - 4) / 4;
    add((u, t, v) => { const x = LEFT * (1 - u), env = Math.sin(Math.min(1, u * 1.04) * Math.PI) ** 0.8; return v.set(x, (o * 0.34 + Math.sin(x * 5.6 - t * 2.6 + i * 0.16) * 0.42 * o) * env * (0.35 + talk(x, t)), Math.cos(x * 2 + i * 0.5 - t) * 0.1 * env); }, { radius: 0.019 });
  }
  // ba nhánh ra ba màn hình
  const targets = [new THREE.Vector3(1.95, 1.4, 0.1), new THREE.Vector3(2.15, 0, 0.45), new THREE.Vector3(1.95, -1.4, 0.1)];
  targets.forEach((to, k) => {
    for (let i = 0; i < 3; i++) add((u, t, v) => { const s = u * u * (3 - 2 * u), x = to.x * u; return v.set(x, to.y * s + Math.sin(x * 5 - t * 2.8 + k * 1.4 + i * 0.5) * 0.085 * (i - 1) * Math.sin(u * Math.PI), to.z * s + (i - 1) * 0.02); }, { radius: 0.017, n: 70 });
  });

  // ---------- ba màn hình ----------
  const slab = new RoundedBoxGeometry(2.75, 1.2, 0.16, 6, 0.08), ceramic = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 });
  const cards = [['Tiếng Việt', 'Xin chào mọi người', true], ['日本語', '皆さん、こんにちは', false], ['English', 'Hello everyone', false]].map(([lang, text, own], k) => {
    const g = new THREE.Group(), body = new THREE.Mesh(slab, ceramic); body.castShadow = true; g.add(body);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(2.62, 1.126), new THREE.MeshBasicMaterial({ map: faceTexture({ lang, text, own }), transparent: true, toneMapped: false })); face.position.z = 0.083; g.add(face);
    g.position.copy(targets[k]).add(new THREE.Vector3(1.32, 0, 0)); g.rotation.y = -0.2; world.add(g); g.userData.y = g.position.y; return g;
  });

  // ---------- khung hình, tương tác ----------
  let px = 0, py = 0, sx = 0, sy = 0, visible = true, raf = 0, last = 0, time = 2.4;
  function fit() {
    const w = canvas.clientWidth, hh = canvas.clientHeight; if (!w || !hh) return;
    renderer.setSize(w, hh, false); cam.aspect = w / hh;
    const wide = getComputedStyle(canvas).position === 'absolute'; // màn hình dọc: cảnh nằm dưới chữ, căn giữa
    world.position.set(wide ? 0.82 : -1.02, wide ? 0.02 : 0, 0); world.scale.setScalar(wide ? 0.68 : 0.84);
    cam.position.z = wide ? Math.max(10.6, 17.4 / cam.aspect) : Math.max(9.6, 13.2 / cam.aspect); cam.userData.z = cam.position.z; cam.updateProjectionMatrix(); draw(0);
  }
  function draw(dt) {
    time += dt; sx += (px - sx) * Math.min(1, dt * 3 || 1); sy += (py - sy) * Math.min(1, dt * 3 || 1);
    strands.forEach((s) => s.update(time));
    cards.forEach((c, i) => { c.position.y = c.userData.y + Math.sin(time * 0.7 + i * 1.3) * 0.035; });
    lens.rotation.y = 0.62 + Math.sin(time * 0.3) * 0.06;
    cam.position.x = sx * 0.9; cam.position.y = 0.25 - sy * 0.5; cam.lookAt(0, 0, 0); renderer.render(scene, cam);
  }
  // chuyển động chậm nên 30 hình/giây là đủ, đỡ nóng máy
  function loop(now) { raf = requestAnimationFrame(loop); if (now - last < 32) return; draw(Math.min(0.06, (now - last) / 1000)); last = now; }
  const sync = () => { cancelAnimationFrame(raf); raf = 0; if (visible && !document.hidden && !calm) { last = performance.now(); raf = requestAnimationFrame(loop); } };
  addEventListener('pointermove', (e) => { if (e.pointerType !== 'touch') { px = (e.clientX / innerWidth) * 2 - 1; py = (e.clientY / innerHeight) * 2 - 1; } }, { passive: true });
  new ResizeObserver(fit).observe(canvas); new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }).observe(canvas); document.addEventListener('visibilitychange', sync);
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); canvas.classList.remove('ready'); cancelAnimationFrame(raf); });
  fit(); sync(); canvas.classList.add('ready');
}

export function backdrop(canvas) {
  const renderer = makeRenderer(canvas, 1.5), scene = new THREE.Scene(); scene.background = new THREE.Color(0xeceef1);
  studio(renderer, scene, 0.34);
  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 60); cam.position.set(0, 0, 13);
  const sun = new THREE.DirectionalLight(0xfff6ee, 2.5); sun.position.set(-7, 6, 3.2); scene.add(sun, new THREE.HemisphereLight(0xffffff, 0xd9dde4, 1.15));
  // mặt sứ dập nổi: các nếp sóng rộng, rất nông
  const g = new THREE.PlaneGeometry(30, 20, 220, 140), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), d = x * 0.52 + y * 0.86 + Math.sin(x * 0.24) * 1.5; p.setZ(i, Math.sin(d * 0.92) * 0.34 * (0.55 + 0.45 * Math.sin(x * 0.18 + 1)) + Math.sin(d * 0.31) * 0.4); }
  g.computeVertexNormals(); scene.add(new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: 0xf2f3f5, roughness: 0.55, clearcoat: 0.35, clearcoatRoughness: 0.5 })));
  let queued = 0;
  const draw = () => { queued = 0; const w = innerWidth, hh = innerHeight; renderer.setSize(w, hh, false); cam.aspect = w / hh; cam.updateProjectionMatrix(); renderer.render(scene, cam); canvas.classList.add('ready'); };
  addEventListener('resize', () => { clearTimeout(queued); queued = setTimeout(draw, 160); });
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); canvas.classList.remove('ready'); }); canvas.addEventListener('webglcontextrestored', draw);
  draw();
}

// tự gắn vào canvas có data-scene; máy không có WebGL thì giữ nền CSS
for (const c of document.querySelectorAll('canvas[data-scene]')) {
  try { const r = { hero, backdrop }[c.dataset.scene](c); r?.catch?.((e) => console.warn('3D:', e.message)); } catch (e) { console.warn('3D:', e.message); }
}
