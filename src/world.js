import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MeshBVH } from 'three-mesh-bvh';
import { PRESETS } from './data.js';
import { shared, atlas, patch, ENV_POS } from './materials.js';
import { Nav } from './nav.js';

const BASE = '/house/';
const SKY_MATS = new Set(['สีผนังภายนอก', 'พื้น 2 แกรนิโต้ 24x24 ผิวหยาบ', 'คอนกรีต']);
const NO_CAP = new Set(['ผ้าม่าน', 'พรม', 'ภาพแขวน', 'กระจกใสสีเขียว 6 มม.', 'กระจกเงา']);
const NO_COLLIDE = new Set(['ผ้าม่าน', 'พรม']);
const GLASS = 'กระจกใสสีเขียว 6 มม.', LED = 'ดวงไฟ LED', FLOOR = 'พื้น 3 แกรนิโต้ 24x24 ผิวเรียบ', LAWN = 'สนามหญ้า';
export const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const v3 = (x, y, z) => new THREE.Vector3(x, z, -y);

export class World {
  constructor(canvas, { mobile, calm }) {
    this.mobile = mobile; this.calm = calm;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.toneMapping = THREE.CustomToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    this.maxDpr = Math.min(devicePixelRatio, mobile ? 1.6 : 2); this.dpr = this.maxDpr; r.setPixelRatio(this.dpr);
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 900);
    const s = (this.sun = new THREE.DirectionalLight(0xffffff, 4)); const q = mobile ? 2048 : 4096; s.castShadow = true; s.shadow.mapSize.set(q, q); s.shadow.bias = -0.0004; s.shadow.normalBias = 0.025; s.shadow.radius = 1.6;
    Object.assign(s.shadow.camera, { left: -21, right: 21, top: 21, bottom: -21, near: 1, far: 110 }); this.scene.add(s, s.target);
    this.mats = {}; this.byKey = {}; this.leaves = []; this.pick = []; this.light = {}; this.preset = null; this.skyEnv = {}; this.fade = null;
    this.tl = new THREE.TextureLoader(); this.pm = new THREE.PMREMGenerator(r); this.aniso = Math.min(8, r.capabilities.getMaxAnisotropy());
    this.big = !mobile && r.capabilities.maxTextureSize >= 8192;
  }

  async image(url, { srgb = true, repeat = false, mip = true } = {}) {
    const res = await fetch(url); if (!res.ok) throw new Error(`โหลด ${url} ไม่สำเร็จ (${res.status})`);
    const bmp = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = mip; t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; }
    t.needsUpdate = true; return t;
  }

  async load(preset, onProgress) {
    let done = 0, total = 0; const parts = {};
    const track = (w, p) => { total += w; return p.then((v) => { done += w; report(); return v; }); };
    const report = () => onProgress(Math.min(1, (done + Object.values(parts).reduce((a, b) => a + b, 0)) / total));
    const glb = async (name, w) => {
      total += w; const res = await fetch(`${BASE}${name}`); if (!res.ok) throw new Error(`โหลด ${name} ไม่สำเร็จ (${res.status})`);
      const len = (!res.headers.get('content-encoding') && +res.headers.get('content-length')) || w * 1e6; const rd = res.body.getReader(), chunks = []; let n = 0;
      for (;;) { const { done: d, value } = await rd.read(); if (d) break; chunks.push(value); n += value.length; parts[name] = Math.min(1, n / len) * w; report(); }
      parts[name] = w; report();
      return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(await new Blob(chunks).arrayBuffer(), '');
    };
    const meta = (this.meta = await (await fetch(`${BASE}scene.json`)).json());
    const tex = {}; const jobs = [];
    for (const [k, t] of Object.entries(meta.tex)) {
      const o = (tex[k] = { ...t }); const big = !['asph', 'bark', 'fmarble', 'fwood'].includes(k);
      const get = () => Promise.all([k !== 'plaster' && this.image(`${BASE}tex/${k}_c.webp`, { repeat: true }).then((x) => (o.map = x)), t.normal && this.normal(t.normal).then((x) => (o.nrm = x)), t.rough && this.image(`${BASE}tex/${k}_r.webp`, { srgb: false, repeat: true }).then((x) => (o.rgh = x))]);
      if (k === 'fmarble' || k === 'fwood') o.get = get; else jobs.push(track(big ? 0.12 : 0.05, get()));
    }
    this.tex = tex;
    const [house, veg] = await Promise.all([glb('house.glb', 1.6), glb('veg.glb', 1.6), track(1.5, this.loadLight(preset)), ...jobs]);
    this.buildHouse(house.scene); this.buildVeg(veg.scene); this.buildGround();
    this.applyLight(preset); this.buildColliders();
  }
  normal(k) { return ((this.nCache ??= {})[k] ??= this.image(`${BASE}tex/${k}_n.webp`, { srgb: false, repeat: true })); }

  // ---------- วัสดุ ----------
  mapTo(t, k, src) { if (!src) return null; const m = src.clone(); const [sx, sy] = this.tex[k].size; m.repeat.set(1 / sx, 1 / sy); m.offset.set(0, 1 - 1 / sy); m.needsUpdate = true; return m; }
  useTex(mat, k) {
    const t = this.tex[k]; t.maps ??= { map: this.mapTo(t, k, t.map), nrm: this.mapTo(t, k, t.nrm), rgh: this.mapTo(t, k, t.rgh) };
    mat.map = t.maps.map; mat.normalMap = t.maps.nrm; const n = k === 'plaster' ? 0.35 : 1; mat.normalScale.set(n, -n); mat.roughnessMap = t.maps.rgh; mat.userData.avg = t.map ? t.avg : null; mat.color.setRGB(1, 1, 1); mat.needsUpdate = true;
  }
  material(name, at, group) {
    const interior = ((at === 'in' || at === 'fu') && !SKY_MATS.has(name)) || (at === 'ex' && name === 'ท็อปหินแกรนิต'); const key = `${name}|${at}|${group}`;
    if (this.byKey[key]) return this.byKey[key];
    const d = this.meta.mats[name] ?? { color: [0.5, 0.5, 0.5], rough: 0.6, metal: 0 }; let m;
    if (name === GLASS) {
      m = patch(new THREE.MeshStandardMaterial({ color: 0x9fb8ac, roughness: 0.03, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }), {});
    } else {
      m = new THREE.MeshStandardMaterial({ roughness: d.rough, metalness: d.metal, side: at === 'si' ? THREE.FrontSide : THREE.DoubleSide, shadowSide: THREE.DoubleSide });
      m.color.setRGB(...d.color); const k = Object.keys(this.tex).find((q) => this.tex[q].mat === name);
      if (k) { this.useTex(m, k); if (k === 'plaster') m.color.setRGB(...d.color); if (m.roughnessMap) m.roughness = 1; else m.roughness = { f2: 0.75, brick: 0.85, pave: 0.85, stone: 0.18, fmarble: 0.12 }[k] ?? d.rough; }
      if (name === LED) { m.emissive.setRGB(1, 0.87, 0.7); m.color.set(0x000000); }
      patch(m, { at, interior, cap: at !== 'si' && !NO_CAP.has(name) });
    }
    m.name = name; m.userData.base = m.color.clone(); m.userData.interior = interior; (this.mats[name] ??= []).push(m); return (this.byKey[key] = m);
  }

  buildHouse(root) {
    root.updateMatrixWorld(true); this.house = root; this.scene.add(root); const meshes = []; root.traverse((o) => o.isMesh && meshes.push(o));
    this.solid = [];
    for (const o of meshes) {
      const owner = o.userData.atlas ? o : o.parent; const at = owner.userData.atlas; const grp = owner.name; const name = o.material.name;
      o.material = this.material(name, at, /roof|ceiling/.test(grp) ? grp : ''); o.userData.mat = name; o.userData.grp = grp;
      o.castShadow = name !== GLASS && name !== LED; o.receiveShadow = true; if (name === GLASS) o.renderOrder = 2;
      if (!/^leaf/.test(grp) && !/roof|ceiling/.test(grp) && !NO_COLLIDE.has(name)) this.solid.push(o);
      if (name === LAWN) this.lawn = o;
    }
    for (const n of root.children.flatMap((c) => (/^leaf/.test(c.name) ? [c] : c.children.filter((d) => /^leaf/.test(d.name))))) {
      const u = n.userData; const L = { node: n, label: u.label === 'หน้าต่างทางเข้า' ? 'ประตูทางเข้า' : u.label, kind: u.kind, amount: u.amount, door: !!u.door, open: !!u.open, t: u.open, from: u.open, base: n.position.clone(), rot: n.rotation.y, init: u.open, axis: u.axis && new THREE.Vector3(u.axis[0], 0, -u.axis[1]) };
      const geos = []; n.updateMatrixWorld(true); const inv = n.matrixWorld.clone().invert();
      n.traverse((o) => { if (o.isMesh) { o.userData.leaf = L; geos.push(plain(o, inv.clone().multiply(o.matrixWorld))); } });
      L.geo = mergeGeometries(geos); L.bvh = new MeshBVH(L.geo); L.geo.computeBoundingBox(); L.center = L.geo.boundingBox.getCenter(new THREE.Vector3()); this.leaves.push(L);
    }
  }
  buildColliders() {
    const geos = this.solid.map((o) => plain(o, o.matrixWorld));
    const cyl = (x, y, r, h) => { const g = new THREE.CylinderGeometry(r, r, h, 8).toNonIndexed(); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g.translate(x, h / 2, -y); return g; };
    for (const v of Object.values(this.meta.veg)) { const big = /ต้นไม้/.test(v.name), pot = /กระถาง/.test(v.name); if (big || pot) for (const [x, y, z] of v.items) geos.push(cyl(x, y, big ? 0.16 : 0.24, big ? 2 : z + 0.95)); }
    const g = mergeGeometries(geos); this.bvh = new MeshBVH(g, { maxLeafSize: 8 }); this.nav = new Nav(this.bvh);
  }

  buildVeg(root) {
    root.updateMatrixWorld(true); const src = {}; const dummy = new THREE.Object3D();
    root.traverse((o) => { if (o.isMesh) { const k = (/^veg/.test(o.name) && !/_\d+_\d+$/.test(o.name) ? o.name : o.parent.name).replace(/^(veg_(?:\d+|far)).*/, '$1'); (src[k] ??= []).push(o); } });
    this.veg = new THREE.Group(); this.scene.add(this.veg);
    const add = (parts, items, { cast = true, far = false, inside = false, keep = 1 } = {}) => {
      for (const o of parts) {
        const name = o.material.name, leafy = /ใบ/.test(name); const key = `veg|${name}|${far}|${inside}`;
        const geo = ((o.userData.geo ??= {})[keep] ??= foliage(o, leafy, keep));
        const m = (this.byKey[key] ??= (() => {
          const d = this.meta.mats[name]; const q = patch(new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(...d.color), roughness: d.rough, side: leafy ? THREE.DoubleSide : THREE.FrontSide, vertexColors: leafy }), { cut: false, wind: leafy && !this.calm && !inside ? 0.007 : 0, leaf: leafy && !inside, haze: far });
          q.userData.interior = inside; (this.mats[name] ??= []).push(q); return q;
        })());
        const im = new THREE.InstancedMesh(geo, m, items.length); items.forEach(([x, y, z, r, s], i) => { dummy.position.copy(v3(x, y, z)); dummy.rotation.y = r; dummy.scale.setScalar(s); dummy.updateMatrix(); im.setMatrixAt(i, dummy.matrix); });
        im.castShadow = cast; im.receiveShadow = !far; im.computeBoundingSphere(); this.veg.add(im);
      }
    };
    const inLot = ([x, y]) => x > -2.5 && x < 13.2;
    for (const [k, v] of Object.entries(this.meta.veg)) {
      if (/ต้นไม้/.test(v.name)) { for (const q of v.items) { const near = inLot(q); add(!near && this.mobile ? src.veg_far : src[k], [q], { cast: near || !this.mobile, keep: near ? (this.mobile ? 0.35 : 0.62) : this.mobile ? 1 : 0.3 }); } }
      else if (/กระถาง/.test(v.name)) { add(src[k], v.items.filter((q) => q[2] > 0.3), { inside: true }); add(src[k], v.items.filter((q) => q[2] <= 0.3)); }
      else { const zone = {}; for (const q of v.items) (zone[`${Math.floor(q[0] / 7)}|${Math.floor(q[1] / 9)}`] ??= []).push(q); for (const z of Object.values(zone)) add(src[k], z); } // แบ่งโซนเพื่อให้ตัดส่วนนอกจอได้
    }
    // แนวต้นไม้ไกล ๆ ให้เส้นขอบฟ้าไม่โล่ง
    const rnd = mulberry(7); const far = []; const n = this.mobile ? 26 : 74;
    while (far.length < n) { const a = rnd() * 6.283, r = 38 + rnd() * 105, x = 5 + Math.cos(a) * r, y = 8 + Math.sin(a) * r; if (y > -13 && y < -3.5) continue; if (y > -40 && y < -13 && Math.abs(x - 5) < 14) continue; far.push([x, y, -0.06, rnd() * 6.283, 1.1 + rnd() * 1.1]); }
    const sect = {}; for (const q of far) (sect[Math.floor(((Math.atan2(q[1] - 8, q[0] - 5) + Math.PI) / 6.2832) * 7.999)] ??= []).push(q); for (const s of Object.values(sect)) add(src.veg_far, s, { cast: false, far: true });
  }

  buildGround() {
    const g = (name, w, h, x, y, z, k) => {
      const geo = new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2).translate(x, z, -y); const p = geo.attributes.position, u = geo.attributes.uv; for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i), 1 + p.getZ(i));
      const m = new THREE.MeshStandardMaterial(); this.useTex(m, k); m.roughness = 0.95; patch(m, { cut: false, haze: true }); m.name = name; (this.mats[name] ??= []).push(m); m.userData.base = m.color.clone(); const o = new THREE.Mesh(geo, m); o.receiveShadow = true; o.userData.ground = true; this.scene.add(o); return o;
    };
    g('ทุ่งหญ้า', 1000, 1000, 5, 5, -0.06, 'grass'); this.road = g('ถนน', 1000, 5.9, 5, -8.55, -0.02, 'asph'); this.kerb = g('ไหล่ทาง', 1000, 0.58, 5, -5.31, 0.005, 'conc');
    if (this.calm && this.mobile) return;
    // กอหญ้า: ใช้แสงจาก lightmap ของสนามตรงตำแหน่งเดียวกัน
    const lp = this.lawn, P = lp.geometry.attributes.position, U = lp.geometry.attributes.uv1; const w = (i) => new THREE.Vector3().fromBufferAttribute(P, i).applyMatrix4(lp.matrixWorld);
    let tri = [0, 1, 2]; const area = (t) => { const [a, b, c] = t.map(w); return Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)); }; for (let i = 3; i < P.count; i++) if (area([0, 1, i]) > area(tri)) tri = [0, 1, i];
    const M = new THREE.Matrix3(), V = new THREE.Matrix3(); const [a, b, c] = tri.map(w); M.set(a.x, b.x, c.x, a.z, b.z, c.z, 1, 1, 1); V.set(U.getX(tri[0]), U.getX(tri[1]), U.getX(tri[2]), U.getY(tri[0]), U.getY(tri[1]), U.getY(tri[2]), 1, 1, 1); const aff = V.multiply(M.invert());
    const areas = [[-2, -4.9, 3.85, -0.2], [9.55, -4.9, 12.8, -0.1], [9.1, -0.1, 12.8, 17.1], [-2, -0.2, -0.2, 17.05], [4.1, 16.2, 9.1, 17.1], [1, 17.5, 12.8, 23.9], [-2, 19.8, 1, 26]]; const sizes = areas.map(([x0, y0, x1, y1]) => (x1 - x0) * (y1 - y0)), sum = sizes.reduce((q, z) => q + z);
    const rnd = mulberry(3), pos = [], nor = [], col = []; for (let i = 0; i < 11; i++) { const r = Math.sqrt(rnd()) * 0.1, t = rnd() * 6.283, x = r * Math.cos(t), z = r * Math.sin(t), q = rnd() * 6.283, h = 0.04 + rnd() * 0.045, lx = (rnd() - 0.5) * 0.06, lz = (rnd() - 0.5) * 0.06; pos.push(x - Math.cos(q) * 0.005, 0, z - Math.sin(q) * 0.005, x + Math.cos(q) * 0.005, 0, z + Math.sin(q) * 0.005, x + lx, h, z + lz); for (let k = 0; k < 3; k++) { nor.push(0, 1, 0); const s = k === 2 ? 1.5 : 0.62; col.push(s, s, s * 0.9); } }
    const geo = new THREE.BufferGeometry(); for (const [k, q] of [['position', pos], ['normal', nor], ['color', col]]) geo.setAttribute(k, new THREE.Float32BufferAttribute(q, 3));
    const mat = patch(new THREE.MeshStandardMaterial({ color: new THREE.Color().setRGB(0.1, 0.2, 0.045), roughness: 0.9, side: THREE.DoubleSide, vertexColors: true }), { grass: { at: 'si', aff }, wind: this.calm ? 0 : 0.12, cut: false }); (this.mats.grass ??= []).push(mat);
    const total = this.mobile ? 7000 : 26000; const d = new THREE.Object3D();
    areas.forEach(([x0, y0, x1, y1], k) => { const count = Math.round((total * sizes[k]) / sum); const im = new THREE.InstancedMesh(geo, mat, count); for (let i = 0; i < count; i++) { d.position.copy(v3(x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), 0)); d.rotation.y = rnd() * 6.283; d.scale.setScalar(0.8 + rnd() * 0.8); d.updateMatrix(); im.setMatrixAt(i, d.matrix); }
      im.receiveShadow = true; im.computeBoundingSphere(); this.scene.add(im); });
  }

  // ---------- แสง ----------
  loadLight(key) {
    return (this.light[key] ??= (async () => {
      const sfx = this.big ? '' : '_m'; const keys = ['in', 'fu', 'ex', 'si']; const [sky, ...lm] = await Promise.all([this.image(`${BASE}light/sky_${key}.webp`, { mip: false }), ...keys.map((k) => this.image(`${BASE}light/lm_${key}_${k}${sfx}.webp`))]);
      const o = { sky, gain: this.meta.light[`lm_${key}_in`], skyGain: this.meta.light[`sky_${key}`] }; keys.forEach((k, i) => { lm[i].anisotropy = 2; o[k] = lm[i]; });
      const c = new OffscreenCanvas(16, 128).getContext('2d'); c.drawImage(sky.image, 0, 0, 16, 128); const p = c.getImageData(0, 62, 16, 1).data; // แถบติดขอบฟ้า
      let r = 0, g = 0, b = 0; for (let i = 0; i < 64; i += 4) { r += p[i]; g += p[i + 1]; b += p[i + 2]; } o.haze = new THREE.Color().setRGB(r / 4080, g / 4080, b / 4080, THREE.SRGBColorSpace).multiplyScalar(o.skyGain);
      return o;
    })().catch((e) => { delete this.light[key]; throw e; }));
  }
  dome() {
    const m = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { a: { value: null }, b: { value: null }, g: { value: new THREE.Vector2() }, m: shared.uMix },
      vertexShader: 'varying vec3 d; void main() { d = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); }',
      fragmentShader: `varying vec3 d; uniform sampler2D a, b; uniform vec2 g; uniform float m;
        void main() { vec3 n = normalize(d); vec2 uv = vec2(atan(n.z, n.x) * .15915494 + .5, .5 - asin(clamp(max(n.y, .004), -1., 1.)) * .31830989);
        gl_FragColor = vec4(mix(textureLod(a, uv, 0.).rgb * g.x, textureLod(b, uv, 0.).rgb * g.y, m), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        }` });
    const o = new THREE.Mesh(new THREE.SphereGeometry(300, 48, 32), m); o.frustumCulled = false; o.renderOrder = -10; return o;
  }
  setSlot(slot, key, L) {
    for (const k of ['in', 'fu', 'ex', 'si']) atlas(k)[slot].value = L[k]; const i = slot === 'a' ? 'x' : 'y'; shared.uGain.value[i] = L.gain;
    const u = (this.sky ??= (() => { const d = this.dome(); this.scene.add(d); return d; })()).material.uniforms; u[slot].value = L.sky; u.g.value[i] = L.skyGain;
  }
  params(key) { const p = PRESETS[key]; const e = (p.el * Math.PI) / 180, a = (p.az * Math.PI) / 180; return { dir: v3(Math.sin(a) * Math.cos(e), Math.cos(a) * Math.cos(e), Math.sin(e)), sun: p.sun, color: new THREE.Color().setRGB(...p.color), ev: p.ev, led: p.led, leaf: p.leaf, amb: new THREE.Color().setRGB(...p.amb) }; }
  setSun(p, dir) {
    const s = this.sun; s.color.copy(p.color); s.intensity = p.sun; this.renderer.toneMappingExposure = 2 ** p.ev; shared.uLeaf.value.copy(p.color).multiplyScalar(p.leaf * 8); shared.uAmb.value.copy(p.amb); for (const m of this.mats[LED] ?? []) m.emissiveIntensity = p.led;
    if (dir) { s.target.position.set(5, 0, -9.5); s.position.copy(s.target.position).addScaledVector(dir, 50); s.target.updateMatrixWorld(); shared.uSunDir.value.copy(dir); this.shadows(); }
  }
  shadows() { this.renderer.shadowMap.needsUpdate = true; this.dirty = true; }
  env(key, L) {
    if (!this.skyEnv[key]) {
      const sc = new THREE.Scene(); const d = this.dome(); d.material.uniforms.a.value = d.material.uniforms.b.value = L.sky; d.material.uniforms.g.value.set(L.skyGain, L.skyGain); sc.add(d);
      const g = new THREE.Mesh(new THREE.CircleGeometry(290, 40).rotateX(-Math.PI / 2).translate(0, -1.6, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(...PRESETS[key].ground) })); sc.add(g);
      this.skyEnv[key] = { out: this.pm.fromScene(sc, 0, 0.1, 400).texture };
    }
    const E = this.skyEnv[key]; const set = (inside) => { for (const list of Object.values(this.mats)) for (const m of list) if (!!m.userData.interior === inside) m.envMap = inside ? E.in : E.out; };
    set(false);
    if (!E.in) { // ถ่ายภาพสะท้อนภายในหลังแสงพร้อม
      for (const list of Object.values(this.mats)) for (const m of list) if (m.userData.interior) m.envMap = E.out;
      const rt = new THREE.WebGLCubeRenderTarget(this.mobile ? 128 : 256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); const cc = new THREE.CubeCamera(0.05, 600, rt); cc.position.copy(ENV_POS); const cut = shared.uCut.value; shared.uCut.value = 99; this.scene.add(cc); cc.update(this.renderer, this.scene); this.scene.remove(cc); shared.uCut.value = cut; E.in = this.pm.fromCubemap(rt.texture).texture; rt.dispose();
    }
    set(true);
  }
  applyLight(key, L) {
    if (!L) { this.light[key].then((x) => this.applyLight(key, x)); return; }
    this.setSlot('a', key, L); this.setSlot('b', key, L); shared.uMix.value = 0; const p = this.params(key); this.setSun(p, p.dir); shared.uHaze.value.copy(L.haze); this.env(key, L); this.preset = key; this.lit = true;
  }
  async setPreset(key) {
    if (key === this.preset || this.want === key) return; this.want = key; const L = await this.loadLight(key); if (this.want !== key) return;
    if (this.fade) this.finishFade(); if (key === this.preset) return;
    for (const k of ['in', 'fu', 'ex', 'si', 'sky']) this.renderer.initTexture(L[k]);
    this.setSlot('b', key, L); this.fade = { key, L, t: 0, a: this.params(this.preset), b: this.params(key), h: shared.uHaze.value.clone(), sw: false };
  }
  finishFade() { const { key, L } = this.fade; this.fade = null; this.applyLight(key, L); this.want = null; }
  tickFade(dt) {
    const F = this.fade; if (!F) return; F.t += dt / (this.calm ? 0.4 : 2.2); const t = Math.min(1, F.t), k = t * t * (3 - 2 * t); shared.uMix.value = k; shared.uHaze.value.lerpColors(F.h, F.L.haze, k);
    // แดดหรี่ลง ย้ายมุมตอนมืดสุด แล้วสว่างขึ้นใหม่ เพื่อคำนวณเงาเพียงครั้งเดียว
    const half = t < 0.5, q = half ? F.a : F.b, amp = Math.abs(1 - 2 * k); const p = { color: q.color, sun: q.sun * amp, ev: F.a.ev + (F.b.ev - F.a.ev) * k, led: F.a.led + (F.b.led - F.a.led) * k, leaf: q.leaf * amp, amb: F.a.amb.clone().lerp(F.b.amb, k) };
    if (!half && !F.sw) { F.sw = true; this.env(F.key, F.L); this.setSun(p, F.b.dir); } else this.setSun(p);
    this.dirty = true; if (t >= 1) this.finishFade();
  }

  // ---------- ปรับแต่ง ----------
  setColor(names, hex) {
    for (const n of names) for (const m of this.mats[n] ?? []) {
      const to = hex ? new THREE.Color(hex) : m.userData.base.clone(); if (hex && m.userData.avg) { const [r, g, b] = m.userData.avg; to.setRGB(to.r / r, to.g / g, to.b / b); }
      this.tint(m, to);
    }
  }
  tint(m, to) { (this.tints ??= new Map()).set(m, { from: m.color.clone(), to, t: 0 }); }
  async setFloor(k) { const t = this.tex[k]; if (t.get) { await t.get(); t.get = null; } for (const m of this.mats[FLOOR]) { this.useTex(m, k); m.roughness = t.rgh ? 1 : k === 'fmarble' ? 0.12 : 0.35; } this.dirty = true; }
  toggle(L, open = !L.open) { if (L.open === open) return; L.open = open; L.from = L.t; L.k = 0; }

  update(dt) {
    shared.uTime.value += dt; this.tickFade(dt);
    for (const L of this.leaves) if (L.k !== undefined) {
      L.k = Math.min(1, L.k + dt / 0.75); L.t = L.from + ((L.open ? 1 : 0) - L.from) * ease(L.k); const q = L.t - L.init;
      if (L.kind === 'swing') L.node.rotation.y = L.rot + q * L.amount * (Math.PI / 180); else L.node.position.copy(L.base).addScaledVector(L.axis, q * L.amount);
      L.node.updateMatrixWorld(true); this.shadows(); if (L.k >= 1) L.k = undefined;
    }
    if (this.tints?.size) { for (const [m, q] of this.tints) { q.t = Math.min(1, q.t + dt / 0.45); m.color.lerpColors(q.from, q.to, ease(q.t)); if (q.t >= 1) this.tints.delete(m); } this.dirty = true; }
  }
  resize(w, h) { this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.dirty = true; }
  render() { this.sky && this.sky.position.copy(this.camera.position); this.renderer.render(this.scene, this.camera); }
}

/** เรขาคณิตตำแหน่งล้วน สำหรับตรวจการชน */
function plain(o, mx) {
  const p = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : p.count, a = new Float32Array(n * 3), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) v.fromBufferAttribute(p, ix ? ix.getX(i) : i).applyMatrix4(mx).toArray(a, i * 3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(a, 3)); return g;
}
/** ใบไม้: normal พองออกจากกลางพุ่ม + เงาในพุ่ม ให้ดูเป็นก้อนนุ่มแทนใบกระจาย */
function foliage(o, leafy, keep = 1) {
  const p = o.geometry.attributes.position, n = p.count, P = new Float32Array(n * 3), v = new THREE.Vector3(), box = new THREE.Box3();
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); v.toArray(P, i * 3); box.expandByPoint(v); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setIndex(leafy && keep < 1 ? thin(P, o.geometry.index, keep) : o.geometry.index);
  if (!leafy) { g.computeVertexNormals(); return g; }
  const c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3()).multiplyScalar(0.5), N = new Float32Array(n * 3), C = new Float32Array(n * 3), rnd = mulberry(11);
  const per = 4; let j = 1; for (let i = 0; i < n; i++) { if (i % per === 0) j = 0.82 + rnd() * 0.36; v.fromArray(P, i * 3).sub(c); const q = new THREE.Vector3(v.x / s.x, v.y / s.y, v.z / s.z), d = Math.min(1, q.length()); const ao = (0.3 + 0.7 * d * d) * (0.72 + 0.28 * Math.max(-1, Math.min(1, q.y))) * j; C.set([ao * 1.12, ao, ao * 0.92], i * 3); q.y += 0.35; q.normalize().toArray(N, i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); return g;
}
/** ลดจำนวนใบแล้วขยายใบที่เหลือชดเชย ให้พุ่มดูแน่นเท่าเดิม */
function thin(P, index, keep) {
  const rnd = mulberry(5), a = index.array, out = [], k = Math.min(1.9, 1 / Math.sqrt(keep)), leaf = new Map();
  for (let i = 0; i < a.length; i += 3) { const key = Math.min(a[i], a[i + 1], a[i + 2]); const id = leafId(a, i, leaf); if (!leaf.has(id)) leaf.set(id, { on: rnd() < keep, v: new Set(), key }); const L = leaf.get(id); if (!L.on) continue; for (let j = 0; j < 3; j++) { out.push(a[i + j]); L.v.add(a[i + j]); } }
  for (const L of leaf.values()) { if (!L.on) continue; const v = [...L.v]; for (let c = 0; c < 3; c++) { const m = v.reduce((s, q) => s + P[q * 3 + c], 0) / v.length; for (const q of v) P[q * 3 + c] = m + (P[q * 3 + c] - m) * k; } }
  return out;
}
/** สามเหลี่ยมที่ใช้จุดร่วมกันคือใบเดียวกัน */
function leafId(a, i, leaf) { leaf.owner ??= new Map(); const o = leaf.owner; const id = o.get(a[i]) ?? o.get(a[i + 1]) ?? o.get(a[i + 2]) ?? i; for (let j = 0; j < 3; j++) o.set(a[i + j], id); return id; }
function mulberry(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
