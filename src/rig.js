import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { ROOMS } from './data.js';
import { shared } from './materials.js';
import { ease } from './world.js';

const EYE = 1.58, R = 0.2, UP = new THREE.Vector3(0, 1, 0);
const seg = new THREE.Line3(), box = new THREE.Box3(), tp = new THREE.Vector3(), cp = new THREE.Vector3(), inv = new THREE.Matrix4(), v = new THREE.Vector3(), dirv = new THREE.Vector3();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const damp = (k, dt) => 1 - Math.exp(-k * dt);
const HOUSE = new THREE.Vector3(4.45, 1.7, -7.2), PLAN = new THREE.Vector3(4.45, 0.4, -8);

/** กล้องสามโหมด: orbit (รอบบ้าน) · walk (เดิน) · plan (ผ่าบ้านดูผัง) เปลี่ยนโหมดด้วยการบินต่อเนื่อง */
export class Rig {
  constructor(world, dom, { calm, mobile, onMode, onTap }) {
    Object.assign(this, { world, dom, calm, mobile, onMode, onTap }); this.cam = world.camera; this.mode = 'orbit'; this.keys = new Set(); this.stick = new THREE.Vector2();
    this.pos = new THREE.Vector3(5.6, 0, 3); this.yaw = 0; this.pitch = 0; this.ty = 0; this.tp = 0; this.vel = new THREE.Vector2(); this.path = null; this.fly = null; this.idle = 0;
    const o = (this.orbit = new OrbitControls(this.cam, dom)); o.enableDamping = true; o.dampingFactor = 0.055; o.rotateSpeed = 0.55; o.zoomSpeed = 0.7; o.enablePan = false; o.autoRotateSpeed = 0.35; o.enabled = false;
    o.addEventListener('start', () => { this.idle = 0; o.autoRotate = false; });
    this.bind();
  }
  get portrait() { return this.cam.aspect < 0.85; }
  fov(mode) { return mode === 'walk' ? (this.portrait ? 78 : 64) : mode === 'plan' ? 32 : this.portrait ? 58 : 38; }
  bind() {
    const d = this.dom; let p = null;
    d.addEventListener('pointerdown', (e) => { if (e.button > 0 || (p && p.id !== e.pointerId)) return; p = { id: e.pointerId, x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now(), moved: false }; if (this.mode === 'walk') d.setPointerCapture?.(e.pointerId); });
    d.addEventListener('pointermove', (e) => {
      if (!p || p.id !== e.pointerId) return; const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (Math.hypot(p.x - p.sx, p.y - p.sy) > 6) p.moved = true;
      if (this.mode === 'walk' && p.moved && !this.fly) { const k = ((this.cam.fov * Math.PI) / 180 / d.clientHeight) * (e.pointerType === 'touch' ? 1.5 : 1.15); this.ty += dx * k; this.tp = THREE.MathUtils.clamp(this.tp + dy * k, -1.25, 1.2); if (this.path) this.path.look = false; }
    });
    const up = (e) => { if (!p || p.id !== e.pointerId) return; if (!p.moved && performance.now() - p.t < 450 && e.type === 'pointerup') this.onTap(e); p = null; };
    d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
    d.addEventListener('wheel', (e) => { if (this.mode !== 'walk') return; e.preventDefault(); this.push = THREE.MathUtils.clamp((this.push ?? 0) - e.deltaY * 0.0022, -1.2, 1.2); this.path = null; }, { passive: false });
    const MOVE = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', ShiftLeft: 'run', ShiftRight: 'run' };
    addEventListener('keydown', (e) => { const k = MOVE[e.code]; if (!k || e.ctrlKey || e.metaKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || this.mode !== 'walk' || this.fly) return; if (k !== 'run' && e.target === document.body) e.preventDefault(); this.keys.add(k); if (k !== 'run') this.path = null; });
    addEventListener('keyup', (e) => this.keys.delete(MOVE[e.code])); addEventListener('blur', () => this.keys.clear());
  }

  // ---------- ท่ากล้องปลายทางของแต่ละโหมด ----------
  pose(mode) {
    const f = this.fov(mode); const q = new THREE.Quaternion(), m = new THREE.Matrix4(); let p, t;
    if (mode === 'walk') { p = this.pos.clone().setY(this.pos.y + EYE); q.setFromEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')); return { p, q, f }; }
    if (mode === 'plan') { t = PLAN.clone(); const h = this.portrait ? 11.4 / this.cam.aspect : 21.6; t.z += this.portrait ? 0.9 : 0.8; p = new THREE.Vector3(t.x, (h / 2 / Math.tan((f * Math.PI) / 360)), t.z + 5.4); }
    else { t = HOUSE.clone(); const s = this.portrait ? 1.35 : 1; p = new THREE.Vector3(t.x + 5.6 * s, 6.2 * s, t.z + 22.5 * s); }
    q.setFromRotationMatrix(m.lookAt(p, t, UP)); return { p, q, f, t };
  }
  start() { const a = this.pose('orbit'); this.cam.position.copy(a.p).add(new THREE.Vector3(-6, 5, 10)); this.cam.quaternion.copy(a.q); this.cam.fov = a.f; this.cam.updateProjectionMatrix(); this.fly = null; this.go('orbit', { time: 3.6 }); }

  /** เปลี่ยนโหมด โดยบินจากตำแหน่งปัจจุบันไปท่าปลายทาง */
  go(mode, { at, yaw, time, then } = {}) {
    const from = this.mode; this.path = null; this.orbit.enabled = false; this.orbit.autoRotate = false; this.keys.clear(); this.vel.set(0, 0); this.push = 0;
    if (mode === 'walk' && at) { const g = this.world.nav.ground(at[0], -at[1], 1.4) ?? 0; this.pos.set(at[0], Math.min(g, 0.45), -at[1]); this.yaw = this.ty = yaw ?? 0; this.pitch = this.tp = -0.05; }
    const b = this.pose(mode), a = { p: this.cam.position.clone(), q: this.cam.quaternion.clone(), f: this.cam.fov }; const L = a.p.distanceTo(b.p);
    // เส้นบินโค้งขึ้นเล็กน้อยเพื่อข้ามรั้วและหลังคา
    const mid = a.p.clone().lerp(b.p, 0.5); if (mode === 'walk' && this.world.cutT > 0.5) mid.set(b.p.x, (a.p.y + b.p.y) / 2.2, b.p.z + 2); else if (from === 'walk' || mode === 'walk') mid.y = Math.max(mid.y, Math.min(6, 2 + L * 0.12));
    this.fly = { a, b, mid, t: 0, T: this.calm ? 0.01 : time ?? THREE.MathUtils.clamp(0.9 + L * 0.06, 1.2, 2.6), cut0: shared.uCut.value, cut1: mode === 'plan' ? 2.32 : 6.6, then }; this.mode = mode; this.onMode(mode);
  }
  land() {
    const { b, then } = this.fly; this.fly = null; const o = this.orbit; this.cam.position.copy(b.p); this.cam.quaternion.copy(b.q);
    if (this.mode !== 'walk') {
      o.target.copy(b.t); const plan = this.mode === 'plan'; o.enablePan = plan; o.screenSpacePanning = false; o.minPolarAngle = plan ? 0 : 0.35; o.maxPolarAngle = plan ? 0.95 : 1.52; const d = b.p.distanceTo(b.t); o.minDistance = plan ? 9 : 12; o.maxDistance = plan ? d * 1.35 : Math.max(36, d * 1.25); o.enabled = true; o.update();
    }
    then?.();
  }

  /** เดินเองไปยังจุดบนแปลนตามเส้นทางที่ไม่ชนผนัง */
  walkTo(x, y, yaw = null, done) {
    const P = this.world.nav.path(this.pos.x, -this.pos.z, x, y); if (!P || P.length < 2) { if (yaw !== null) this.turnTo(yaw); done?.(); return !!P; }
    const s = [0]; for (let i = 1; i < P.length; i++) s.push(s[i - 1] + P[i].distanceTo(P[i - 1])); const L = s.at(-1);
    if (this.calm) { this.pos.set(P.at(-1).x, this.pos.y, -P.at(-1).y); this.pos.y = this.floor() ?? this.pos.y; if (yaw !== null) this.turnTo(yaw); done?.(); return true; }
    this.path = { P, s, L, d: 0, v: 0, max: THREE.MathUtils.clamp(L / 3.6, 1.5, 4.2), yaw, look: true, done }; return true;
  }
  turnTo(yaw) { this.ty = this.yaw + wrap(yaw - this.yaw); this.tp = -0.05; }
  sample(d) { const { P, s, L } = this.path; d = THREE.MathUtils.clamp(d, 0, L); let i = 1; while (i < s.length - 1 && s[i] < d) i++; return P[i - 1].clone().lerp(P[i], (d - s[i - 1]) / Math.max(1e-6, s[i] - s[i - 1])); }

  floor() { const g = this.world.nav.ground(this.pos.x, this.pos.z, this.pos.y + 0.75); return g !== null && g < this.pos.y + 0.36 ? g : g === null ? 0 : null; }
  push1(bvh, m) {
    inv.copy(m).invert(); seg.start.set(this.pos.x, this.pos.y + 0.36 + R, this.pos.z).applyMatrix4(inv); seg.end.set(this.pos.x, this.pos.y + 1.6 - R, this.pos.z).applyMatrix4(inv); const sx = seg.start.x, sz = seg.start.z; box.setFromPoints([seg.start, seg.end]).expandByScalar(R);
    bvh.shapecast({ intersectsBounds: (b) => b.intersectsBox(box), intersectsTriangle: (t) => { const d = t.closestPointToSegment(seg, tp, cp); if (d < R) { dirv.subVectors(cp, tp).setY(0); const l = dirv.length(); if (l > 1e-5) { dirv.multiplyScalar((R - d) / l); seg.start.add(dirv); seg.end.add(dirv); } } } });
    v.set(seg.start.x - sx, 0, seg.start.z - sz).transformDirection(m); const k = Math.hypot(seg.start.x - sx, seg.start.z - sz); this.pos.x += v.x * k; this.pos.z += v.z * k;
  }
  collide() { const I = (this.I ??= new THREE.Matrix4()); this.push1(this.world.bvh, I); for (const L of this.world.leaves) { v.copy(L.center).applyMatrix4(L.node.matrixWorld); if (Math.hypot(v.x - this.pos.x, v.z - this.pos.z) < 1.4) this.push1(L.bvh, L.node.matrixWorld); } }

  walk(dt) {
    const k = this.keys;
    if (this.path) {
      const A = this.path, rest = A.L - A.d; const want = Math.min(A.max, Math.sqrt(2 * 2.2 * Math.max(rest, 0)) + 0.05); A.v += (want - A.v) * damp(want > A.v ? 2.6 : 12, dt); A.d = Math.min(A.L, A.d + A.v * dt);
      const p = this.sample(A.d), q = this.sample(A.d + 1.3); this.pos.x = p.x; this.pos.z = -p.y;
      if (A.look) { const near = A.yaw !== null && rest < 1.5; if (near) this.ty = this.yaw + wrap(A.yaw - this.yaw); else if (rest > 0.35) this.ty = this.yaw + wrap(Math.atan2(-(q.x - p.x), q.y - p.y) - this.yaw); this.tp += (-0.05 - this.tp) * damp(2, dt); }
      for (const L of this.world.leaves) if (L.door && !L.open) { v.copy(L.center).applyMatrix4(L.node.matrixWorld); const ahead = this.sample(A.d + 1.1); if (Math.hypot(v.x - ahead.x, -v.z - ahead.y) < 0.6) this.world.toggle(L, true); }
      if (rest < 0.012) { this.path = null; A.done?.(); }
    } else {
      if (k.has('tl')) this.ty += 1.9 * dt; if (k.has('tr')) this.ty -= 1.9 * dt;
      let f = (k.has('f') ? 1 : 0) - (k.has('b') ? 1 : 0) - this.stick.y + (this.push ?? 0), r = (k.has('r') ? 1 : 0) - (k.has('l') ? 1 : 0) + this.stick.x; if (this.push) this.push *= 1 - damp(5, dt); const n = Math.max(1, Math.hypot(f, r)); const sp = k.has('run') ? 4.2 : 2.1;
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw); v.set(((-s * f + c * r) / n) * sp, 0, ((-c * f - s * r) / n) * sp); const q = damp(9, dt); this.vel.x += (v.x - this.vel.x) * q; this.vel.y += (v.z - this.vel.y) * q;
      const d = Math.hypot(this.vel.x, this.vel.y) * dt; if (d > 1e-5) { const m = Math.ceil(d / 0.05); for (let i = 0; i < m; i++) { const x = this.pos.x, z = this.pos.z; this.pos.x += (this.vel.x * dt) / m; this.pos.z += (this.vel.y * dt) / m; this.collide(); if (this.floor() === null) { this.pos.x = x; this.pos.z = z; break; } } this.pos.x = THREE.MathUtils.clamp(this.pos.x, -1.75, 12.55); this.pos.z = THREE.MathUtils.clamp(this.pos.z, -25.5, 9.2); }
    }
    const g = this.floor(); if (g !== null) this.pos.y += (g - this.pos.y) * damp(11, dt);
    const L = this.path ? 3.2 : 16; this.yaw += (this.ty - this.yaw) * damp(L, dt); this.pitch += (this.tp - this.pitch) * damp(L, dt);
    this.cam.position.set(this.pos.x, this.pos.y + EYE, this.pos.z); this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  get moving() { return !!this.fly || !!this.path || this.keys.size > 0 || this.vel.lengthSq() > 1e-5 || Math.abs(this.ty - this.yaw) > 1e-4 || Math.abs(this.tp - this.pitch) > 1e-4 || this.stick.lengthSq() > 0 || Math.abs(this.push ?? 0) > 1e-3; }
  update(dt) {
    this.shift(dt); const F = this.fly;
    if (F) {
      F.t = Math.min(1, F.t + dt / F.T); const k = ease(F.t), u = 1 - k; const { a, b, mid } = F;
      this.cam.position.set(0, 0, 0).addScaledVector(a.p, u * u).addScaledVector(mid, 2 * u * k).addScaledVector(b.p, k * k); this.cam.quaternion.slerpQuaternions(a.q, b.q, k); this.cam.fov = a.f + (b.f - a.f) * k; this.cam.updateProjectionMatrix();
      const c = F.cut1 < 6 ? Math.min(1, k * 1.15) : k; shared.uCut.value = F.cut0 > 90 && F.cut1 > 6 ? 99 : Math.min(F.cut0, 6.6) + (F.cut1 - Math.min(F.cut0, 6.6)) * c; if (k >= 1 && F.cut1 > 6) shared.uCut.value = 99; this.world.cutT = this.mode === 'plan' ? 1 : 0;
      if (F.t >= 1) this.land(); return true;
    }
    if (this.mode === 'walk') { const m = this.moving; this.walk(dt); return m; }
    this.idle += dt; if (this.mode === 'orbit' && !this.calm && this.idle > 5) this.orbit.autoRotate = true;
    return this.orbit.update(dt) || this.orbit.autoRotate;
  }
  /** ก่อนเริ่มชม เลื่อนบ้านไปทางขวาให้ข้อความมีที่ว่าง */
  shift(dt) { const want = !this.portrait && !document.body.classList.contains('started') ? 1 : 0; const s = (this.off ??= want); if (Math.abs(want - s) < 0.001 && s === this.offSet) return; this.off = Math.abs(want - s) < 0.001 ? want : s + (want - s) * damp(this.calm ? 60 : 2.4, dt); this.offSet = this.off; const w = innerWidth, h = innerHeight; if (this.off > 0) this.cam.setViewOffset(w, h, -w * 0.15 * this.off, 0, w, h); else this.cam.clearViewOffset(); }
  refit() { this.offSet = null; if (!this.fly) { this.cam.fov = this.fov(this.mode); this.cam.updateProjectionMatrix(); if (this.mode !== 'walk') { const b = this.pose(this.mode); this.cam.position.copy(b.p); this.cam.quaternion.copy(b.q); this.fly = { b }; this.land(); } } else { this.fly.b = this.pose(this.mode); } }
  room() {
    if (this.mode !== 'walk') return null; const x = this.pos.x, y = -this.pos.z; let hit = ROOMS.find((r) => r.box && x >= r.box[0] && x < r.box[2] && y >= r.box[1] && y < r.box[3]);
    return hit ?? (y > 12 ? ROOMS.at(-1) : ROOMS[0]);
  }
}
