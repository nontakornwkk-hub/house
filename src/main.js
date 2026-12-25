import '@fontsource/ibm-plex-sans-thai/thai-400.css';
import '@fontsource/ibm-plex-sans-thai/thai-500.css';
import '@fontsource/ibm-plex-sans-thai/thai-600.css';
import '@fontsource/ibm-plex-sans-thai/latin-400.css';
import '@fontsource/ibm-plex-sans-thai/latin-500.css';
import '@fontsource/ibm-plex-sans-thai/latin-600.css';
import './style.css';
import * as THREE from 'three';
import { World } from './world.js';
import { Rig } from './rig.js';
import { drawPlan } from './plan.js';
import { ROOMS, TOUR, FINISHES, FLOORS, WALL_COLORS, LIVING_WALLS, PRESETS } from './data.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#view'), body = document.body;
const mobile = matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 820;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rad = (d) => (d * Math.PI) / 180;

// ---------- สถานะที่แชร์ผ่านลิงก์ได้ ----------
const state = { t: 'DAY', f: 'f3', c: {}, w: {} };
try { const h = new URLSearchParams(location.hash.slice(1)); if (PRESETS[h.get('t')]) state.t = h.get('t'); if (FLOORS.some((f) => f.id === h.get('f'))) state.f = h.get('f'); for (const [k, v] of h) { const i = +v; const F = FINISHES.find((q) => q.id === k); if (F?.options[i]) state.c[k] = i; if (k.startsWith('w-') && WALL_COLORS[i] && ROOMS.some((r) => r.id === k.slice(2))) state.w[k.slice(2)] = i; } } catch { /* ลิงก์ไม่สมบูรณ์ ใช้ค่าเริ่มต้น */ }
const hash = () => { const h = new URLSearchParams(); if (state.t !== 'DAY') h.set('t', state.t); if (state.f !== 'f3') h.set('f', state.f); for (const k in state.c) h.set(k, state.c[k]); for (const k in state.w) h.set(`w-${k}`, state.w[k]); return h.toString(); };
const save = () => history.replaceState(null, '', hash() ? `#${hash()}` : location.pathname + location.search);

// ---------- หน้าโหลด: ผังบ้านค่อย ๆ ถูกวาดตามความคืบหน้าจริง ----------
const intro = drawPlan(); $('#loader-plan').append(intro.svg);
const strokes = [...intro.svg.querySelectorAll('.lines [pathLength]')]; let shown = 0, target = 0;
let tickAt = performance.now();
const drawTick = () => { const now = performance.now(); shown += (target - shown) * (1 - Math.exp(-(now - tickAt) / 170)); tickAt = now; const n = strokes.length; strokes.forEach((e, i) => { const k = Math.max(0, Math.min(1, shown * (n + 5) - i) ); e.style.strokeDashoffset = 1 - k; }); $('#loader-pct').textContent = `${Math.round(shown * 100)}%`; if (!body.classList.contains('ready')) requestAnimationFrame(drawTick); };
drawTick();

let world, rig, tour = null, hover = null, curRoom = null;
const toast = (t) => { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.k); toast.k = setTimeout(() => e.classList.remove('on'), 2600); };

// ---------- ผังย่อ ----------
const mini = drawPlan({ interactive: true }); $('#plan-body').append(mini.svg);
for (const [id, g] of Object.entries(mini.roomEls)) { const go = () => visit(id); g.addEventListener('click', go); g.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } }); }

function visit(id, done) {
  const r = ROOMS.find((q) => q.id === id); if (!done) stopTour(); if (!rig) return; body.classList.add('started');
  if (rig.mode === 'walk' && !rig.fly) { if (!rig.walkTo(r.at[0], r.at[1], rad(r.yaw), done)) rig.go('walk', { at: r.at, yaw: rad(r.yaw), then: done }); }
  else rig.go('walk', { at: r.at, yaw: rad(r.yaw), then: done });
}
function enterHouse() {
  body.classList.add('started');
  rig.go('walk', { at: [5.9, -4.4], yaw: rad(6), time: 2.6, then: () => rig.walkTo(4.75, 3.2, rad(-32)) });
}
function startTour() {
  let i = 0; tour = { t: 0 }; $('#tour').setAttribute('aria-pressed', 'true'); body.classList.add('started');
  const next = () => { if (!tour) return; if (i >= TOUR.length) { stopTour(); return; } visit(TOUR[i++], () => { if (tour) tour.t = setTimeout(next, 2600); }); };
  next();
}
function stopTour() { if (!tour) return; clearTimeout(tour.t); tour = null; $('#tour').setAttribute('aria-pressed', 'false'); if (rig.path) rig.path.done = null; }

// ---------- แผงแต่งบ้าน ----------
const drawer = $('#drawer'); const swatch = (o, on, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'swatch'; b.title = o.name; b.setAttribute('aria-label', o.name); b.setAttribute('aria-pressed', on); if (o.hex) b.style.setProperty('--c', o.hex); else b.classList.add('orig'); b.addEventListener('click', fn); return b; };
const row = (label, opts, cur, pick) => { const d = document.createElement('div'); d.className = 'row'; const h = document.createElement('div'); h.className = 'row-head'; const a = document.createElement('span'); a.textContent = label; const v = document.createElement('span'); v.className = 'val'; v.textContent = cur === undefined ? 'ตามแบบ' : opts[cur].name; h.append(a, v); const s = document.createElement('div'); s.className = 'swatches'; s.append(swatch({ name: 'ตามแบบ' }, cur === undefined, () => pick(undefined)), ...opts.map((o, i) => swatch(o, cur === i, () => pick(i)))); d.append(h, s); return d; };
function drawPanel() {
  const w = $('#walls'), r = curRoom?.wall ? curRoom : ROOMS.find((q) => q.id === 'living'); const top = drawer.querySelector('.drawer-body').scrollTop;
  const sel = $('#wall-room'); sel.value = r.id; w.replaceChildren(row(r.id === 'living' ? 'ผนังรับแขกและครัว' : `ผนัง${r.name}`, WALL_COLORS, state.w[r.id], (i) => { set(state.w, r.id, i); applyWall(r.id); }));
  $('#floors').replaceChildren(...FLOORS.map((f) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'floor'; b.setAttribute('aria-pressed', state.f === f.id); b.innerHTML = `<img src="/house/tex/${f.id}_c.webp" alt="" loading="lazy"><span>${f.name}</span>`; b.addEventListener('click', async () => { state.f = f.id; save(); drawPanel(); await world.setFloor(f.id); }); return b; }));
  $('#finishes').replaceChildren(...FINISHES.map((F) => row(F.label, F.options, state.c[F.id], (i) => { set(state.c, F.id, i); applyFinish(F); })));
  drawer.querySelector('.drawer-body').scrollTop = top;
}
const set = (o, k, i) => { if (i === undefined) delete o[k]; else o[k] = i; save(); drawPanel(); };
const applyFinish = (F) => world.setColor(F.mats, F.options[state.c[F.id]]?.hex);
const applyWall = (id) => world.setColor(id === 'living' ? LIVING_WALLS : [ROOMS.find((r) => r.id === id).wall], WALL_COLORS[state.w[id]]?.hex);
$('#wall-room').append(...ROOMS.filter((r) => r.wall || r.id === 'living').map((r) => new Option(r.id === 'living' ? 'รับแขก / ครัว' : r.name, r.id)));
$('#wall-room').addEventListener('change', (e) => { const id = e.target.value; curRoom = ROOMS.find((r) => r.id === id); drawPanel(); visit(id); });
const openDrawer = (on) => { drawer.inert = !on; body.classList.toggle('drawer-open', on); $('#open-drawer').setAttribute('aria-expanded', on); if (on) $('#close-drawer').focus({ preventScroll: true }); };
$('#open-drawer').addEventListener('click', () => openDrawer(!body.classList.contains('drawer-open'))); $('#close-drawer').addEventListener('click', () => { openDrawer(false); $('#open-drawer').focus({ preventScroll: true }); });
$('#reset').addEventListener('click', () => { state.c = {}; state.w = {}; state.f = 'f3'; save(); drawPanel(); FINISHES.forEach(applyFinish); ROOMS.filter((r) => r.wall || r.id === 'living').forEach((r) => applyWall(r.id)); world.setFloor('f3'); toast('คืนค่าสีและพื้นตามแบบแล้ว'); });

// ---------- ปุ่มควบคุม ----------
const press = (sel, val, attr) => document.querySelectorAll(sel).forEach((b) => b.setAttribute('aria-pressed', b.dataset[attr] === val));
document.querySelectorAll('button[data-mode]').forEach((b) => b.addEventListener('click', () => { stopTour(); const m = b.dataset.mode; if (!rig || (rig.mode === m && !rig.fly)) return; body.classList.add('started'); if (m === 'walk') enterHouse(); else rig.go(m); }));
document.querySelectorAll('button[data-time]').forEach((b) => b.addEventListener('click', () => setTime(b.dataset.time)));
async function setTime(t) { state.t = t; save(); press('button[data-time]', t, 'time'); body.dataset.time = t; body.classList.add('busy'); try { await world.setPreset(t); } catch { toast('โหลดแสงช่วงนี้ไม่สำเร็จ ลองกดอีกครั้ง'); } body.classList.remove('busy'); }
$('#enter').addEventListener('click', enterHouse); $('#tour').addEventListener('click', () => (tour ? stopTour() : startTour()));
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* บางเบราว์เซอร์ไม่ให้สิทธิ์ ใช้วิธีเดิมแทน */ }
  const t = Object.assign(document.createElement('textarea'), { value: text, readOnly: true }); t.style.cssText = 'position:fixed;top:0;opacity:0'; body.append(t); t.select();
  const ok = document.execCommand('copy'); t.remove(); if (!ok) throw new Error('copy');
}
$('#share').addEventListener('click', async () => { save(); try { if (mobile && navigator.share) await navigator.share({ title: document.title, url: location.href }); else { await copy(location.href); toast('คัดลอกลิงก์พร้อมสีที่เลือกแล้ว'); } } catch (e) { if (e.name !== 'AbortError') toast('คัดลอกไม่สำเร็จ คัดลอกจากแถบที่อยู่แทนได้'); } });
const full = $('#full'); if (!document.documentElement.requestFullscreen) full.hidden = true; full.addEventListener('click', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
const help = $('#help'); $('#open-help').addEventListener('click', () => help.showModal()); help.addEventListener('click', (e) => { if (e.target === help) help.close(); });
$('#plan-toggle').addEventListener('click', () => { const c = body.classList.toggle('plan-hidden'); $('#plan-toggle').setAttribute('aria-expanded', !c); });
addEventListener('keydown', (e) => { if (e.key === 'Escape' && body.classList.contains('drawer-open')) openDrawer(false); if (e.key === 'e' && hover?.leaf && rig.mode === 'walk') world.toggle(hover.leaf); });

// จอยสติ๊กสำหรับมือถือ
const joy = $('#joy'); { let id = null; const knob = joy.firstElementChild; const mv = (e) => { const r = joy.getBoundingClientRect(), R = r.width / 2; let x = (e.clientX - r.left - R) / R, y = (e.clientY - r.top - R) / R; const l = Math.hypot(x, y); if (l > 1) { x /= l; y /= l; } rig.stick.set(Math.abs(x) < 0.12 ? 0 : x, Math.abs(y) < 0.12 ? 0 : y); knob.style.transform = `translate(${x * R * 0.55}px, ${y * R * 0.55}px)`; rig.path = null; }; const end = () => { id = null; rig?.stick.set(0, 0); knob.style.transform = ''; }; joy.addEventListener('pointerdown', (e) => { if (!rig) return; stopTour(); id = e.pointerId; joy.setPointerCapture(id); mv(e); }); joy.addEventListener('pointermove', (e) => e.pointerId === id && mv(e)); joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end); }

// ---------- ชี้และแตะในฉาก ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); const ring = new THREE.Mesh(new THREE.RingGeometry(0.15, 0.185, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false })); ring.renderOrder = 5;
const tip = $('#tip');
function probe(e) {
  const b = canvas.getBoundingClientRect(); ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(ndc, world.camera); const R = ray.ray; const h = world.bvh.raycastFirst(R, THREE.DoubleSide); let best = h ? { d: h.distance, p: h.point, n: h.face.normal } : null, leaf = null;
  if (!best || R.direction.y < 0) { const t = R.origin.y / -R.direction.y; if (t > 0 && (!best || t < best.d - 0.05) && !h) best = { d: t, p: R.at(t, new THREE.Vector3()), n: new THREE.Vector3(0, 1, 0) }; }
  const inv = new THREE.Matrix4(); for (const L of world.leaves) { inv.copy(L.node.matrixWorld).invert(); const r = R.clone().applyMatrix4(inv); const q = L.bvh.raycastFirst(r, THREE.DoubleSide); if (q) { const p = q.point.applyMatrix4(L.node.matrixWorld), d = p.distanceTo(R.origin); if (!best || d < best.d + 0.02) { best = { d, p, n: null }; leaf = L; } } }
  return best && { ...best, leaf };
}
const reach = 7;
canvas.addEventListener('pointermove', (e) => { if (e.pointerType === 'touch' || e.buttons) { if (e.buttons) { hover = null; tip.classList.remove('on'); } return; } mouse = e; });
canvas.addEventListener('pointerleave', () => { mouse = null; hover = null; tip.classList.remove('on'); });
let mouse = null;
function hoverTick() {
  if (!mouse || rig.mode !== 'walk' || rig.fly) { if (hover) { hover = null; tip.classList.remove('on'); canvas.style.cursor = ''; } return; }
  const h = probe(mouse); hover = h; const onLeaf = h?.leaf && h.d < reach; canvas.style.cursor = onLeaf ? 'pointer' : 'grab'; tip.classList.toggle('on', !!onLeaf);
  if (onLeaf) { tip.textContent = `${h.leaf.open ? 'ปิด' : 'เปิด'}${h.leaf.label}`; tip.style.transform = `translate(${mouse.clientX + 14}px, ${mouse.clientY + 16}px)`; }
  hover.floor = !onLeaf && h.n && Math.abs(h.n.y) > 0.8 && h.p.y < 0.5 && h.d < 16;
}
function tap(e) {
  if (!world?.lit || rig.fly) return; stopTour();
  if (rig.mode === 'walk') { const h = probe(e); if (!h) return; if (h.leaf && h.d < reach) { world.toggle(h.leaf); return; } if (h.p.y < 0.6 && h.d < 16) { if (rig.walkTo(h.p.x, -h.p.z)) { ring.position.copy(h.p).y += 0.012; ring.userData.flash = 1; } } }
  else if (rig.mode === 'plan') { const b = canvas.getBoundingClientRect(); ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1); ray.setFromCamera(ndc, world.camera); const R = ray.ray, t = (R.origin.y - 0.4) / -R.direction.y, p = R.at(t, new THREE.Vector3()); const r = ROOMS.find((q) => q.box && p.x > q.box[0] && p.x < q.box[2] && -p.z > q.box[1] && -p.z < q.box[3]); if (r) visit(r.id); }
}

function roomTick() {
  const r = rig.room(); if (r?.id !== roomTick.id) { roomTick.id = r?.id; for (const [id, g] of Object.entries(mini.roomEls)) g.classList.toggle('here', id === r?.id); $('#room-name').textContent = r ? r.name : rig.mode === 'plan' ? 'ผังบ้าน' : 'บ้านทั้งหลัง'; $('#room-dim').textContent = r ? (r.dim ? `${r.dim} ม.` : r.note) : '8.90 × 16.00 ม.'; if (r?.wall || r?.id === 'living' || r?.id === 'kitchen') { curRoom = r.wall ? r : ROOMS.find((q) => q.id === 'living'); if (body.classList.contains('drawer-open')) drawPanel(); } }
  if (rig.mode === 'walk') mini.setMe(rig.pos.x, -rig.pos.z, rig.yaw, true); else { const d = world.camera.getWorldDirection(new THREE.Vector3()); mini.setMe(THREE.MathUtils.clamp(world.camera.position.x, 0, 9), Math.max(-1.1, Math.min(16, -world.camera.position.z)), Math.atan2(-d.x, -d.z), false); }
}

// ---------- วงรอบแสดงผล ----------
let last = 0, slow = 0, fast = 0, quiet = 0, n = 0;
function frame(t) {
  requestAnimationFrame(frame); const raw = (t - last) / 1000; last = t; const dt = Math.min(raw, 0.05); if (document.hidden) return;
  world.update(dt); const moving = rig.update(dt); if (n++ % 3 === 0) { hoverTick(); roomTick(); } if (!world.nav.ready && !rig.fly && n > 60) world.nav.build(4);
  const fl = (ring.userData.flash = Math.max(0, (ring.userData.flash ?? 0) - dt * 1.3)); if (!fl && hover?.floor) ring.position.set(hover.p.x, hover.p.y + 0.012, hover.p.z); const want = fl ? fl : hover?.floor ? 0.55 : 0; const o = ring.material.opacity; ring.material.opacity += (want - o) * 0.22; const s = 1 + (fl ? (1 - fl) * 0.8 : 0); ring.scale.set(s, 1, s); ring.visible = ring.material.opacity > 0.01;
  // มือถือ: วาดเฉพาะตอนมีการเปลี่ยนแปลง เพื่อประหยัดแบต
  quiet = moving || world.dirty || ring.visible ? 0 : quiet + 1; world.dirty = false; if (quiet > 3 && (mobile || calm)) return; world.render();
  // ปรับความละเอียดตามแรงเครื่อง
  if (raw < 0.2 && moving) { slow = raw > 1 / 40 ? slow + 1 : Math.max(0, slow - 1); fast = raw < 1 / 56 ? fast + 1 : 0; if (slow > 24 && world.dpr > 0.8) { world.dpr = Math.max(0.8, world.dpr * 0.85); slow = 0; size(); } else if (fast > 420 && world.dpr < world.maxDpr) { world.dpr = Math.min(world.maxDpr, world.dpr * 1.12); fast = 0; size(); } }
}
const size = () => world.resize(innerWidth, innerHeight);

async function boot() {
  world = new World(canvas, { mobile, calm }); rig = new Rig(world, canvas, { calm, mobile, onTap: tap, onMode: (m) => { body.dataset.mode = m; press('button[data-mode]', m, 'mode'); } });
  body.dataset.time = state.t; press('button[data-time]', state.t, 'time'); size(); drawPanel(); openDrawer(false);
  await world.load(state.t, (p) => (target = p)); const L = await world.light[state.t]; if (!world.lit) world.applyLight(state.t, L); world.scene.add(ring);
  for (const F of FINISHES) if (state.c[F.id] !== undefined) applyFinish(F); for (const id in state.w) applyWall(id); if (state.f !== 'f3') await world.setFloor(state.f);
  await world.renderer.compileAsync(world.scene, world.camera); rig.start(); world.render(); target = 1;
  await new Promise((r) => { const w = () => (shown > 0.985 ? r() : requestAnimationFrame(w)); w(); });
  body.classList.add('ready'); requestAnimationFrame((t) => { last = t; frame(t); });
  let rt; addEventListener('resize', () => { size(); clearTimeout(rt); rt = setTimeout(() => rig.refit(), 120); });
  // โหลดแสงช่วงอื่นล่วงหน้าตอนว่าง (เฉพาะเครื่องใหญ่)
  if (!mobile && !navigator.connection?.saveData) setTimeout(() => Object.keys(PRESETS).forEach((k) => world.loadLight(k).catch(() => {})), 4000);
}
if (import.meta.env.DEV) globalThis.__house = { get world() { return world; }, get rig() { return rig; }, visit, setTime, step: (s) => { for (let i = 0; i < s * 30; i++) { world.update(1 / 30); rig.update(1 / 30); } hoverTick(); roomTick(); world.render(); world.render(); } };
boot().catch((e) => { console.error(e); body.classList.add('failed'); $('#loader-msg').textContent = /WebGL/i.test(e.message) ? 'เบราว์เซอร์นี้เปิดภาพ 3 มิติไม่ได้ ลองเปิดด้วย Chrome, Edge หรือ Safari รุ่นล่าสุด' : 'โหลดบ้านไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่'; $('#retry').hidden = false; });
$('#retry').addEventListener('click', () => location.reload());
