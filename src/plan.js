import { ROOMS, WALLS, WINDOWS, DOORS, ENTRY } from './data.js';

const NS = 'http://www.w3.org/2000/svg';
const el = (n, a = {}, p) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); p?.append(e); return e; };
const Y = (y) => 16 - y; // ถนนอยู่ด้านล่างของผัง

/** วาดผังบ้านจากพิกัดในแบบ ใช้ทั้งหน้าโหลดและผังย่อ */
export function drawPlan({ interactive = false } = {}) {
  const svg = el('svg', { viewBox: '-0.5 -1.6 10 18.2', class: 'plan-svg', role: interactive ? 'group' : 'img', 'aria-label': 'ผังพื้นบ้าน' });
  const fills = el('g', { class: 'rooms' }, svg);
  const roomEls = {};
  for (const r of ROOMS) {
    if (!r.box) continue;
    const [x0, y0, x1, y1] = r.box;
    const g = el('g', { class: `room room-${r.id}`, 'data-room': r.id }, fills);
    if (interactive) { g.setAttribute('tabindex', 0); g.setAttribute('role', 'button'); g.setAttribute('aria-label', `ไปที่${r.name}`); }
    el('rect', { x: x0, y: Y(y1), width: x1 - x0, height: y1 - y0 }, g);
    if (interactive) { const t = el('text', { x: (x0 + x1) / 2, y: Y((y0 + y1) / 2) + 0.2 }, g); t.textContent = r.name; }
    roomEls[r.id] = g;
  }
  const ln = (x0, y0, x1, y1, c, p = lines) => el('line', { x1: x0, y1: Y(y0), x2: x1, y2: Y(y1), class: c, pathLength: 1 }, p);
  const lines = el('g', { class: 'lines' }, svg);
  ln(9, 2, 9, -0.1, 'thin'); ln(9, -0.1, 4, -0.1, 'thin'); ln(0, 16.1, 0, 17.1, 'thin'); ln(0, 17.1, 4, 17.1, 'thin'); ln(4, 17.1, 4, 16.1, 'thin');
  for (const w of WALLS) ln(...w, 'wall');
  const span = ([x, y, ax, w], c) => ln(ax === 'h' ? x - w / 2 : x, ax === 'v' ? y - w / 2 : y, ax === 'h' ? x + w / 2 : x, ax === 'v' ? y + w / 2 : y, c);
  for (const w of WINDOWS) { span(w, 'gap'); span(w, 'win'); }
  span(ENTRY, 'gap'); span([ENTRY[0] + 0.42, ENTRY[1], 'h', 0.86], 'win');
  for (const d of DOORS) {
    span(d, 'gap');
    const [x, y, ax, w, h, s] = d; const hx = ax === 'h' ? x + (h * w) / 2 : x; const hy = ax === 'v' ? y + (h * w) / 2 : y;
    const tx = ax === 'h' ? hx : x + s * w; const ty = ax === 'v' ? hy : y + s * w; const ox = ax === 'h' ? x - (h * w) / 2 : x; const oy = ax === 'v' ? y - (h * w) / 2 : y;
    const cross = (tx - hx) * (oy - hy) - (ty - hy) * (ox - hx);
    el('path', { d: `M${hx} ${Y(hy)}L${tx} ${Y(ty)}A${w} ${w} 0 0 ${cross > 0 ? 0 : 1} ${ox} ${Y(oy)}`, class: 'door', pathLength: 1 }, lines);
  }
  let me;
  if (interactive) { me = el('g', { class: 'me' }, svg); el('path', { d: 'M0 0L-1.05 -1.9A2.2 2.2 0 0 1 1.05 -1.9Z', class: 'cone' }, me); el('circle', { r: 0.3 }, me); }
  return { svg, roomEls, setMe: (x, y, yaw, show = true) => { me.style.display = show ? '' : 'none'; me.setAttribute('transform', `translate(${x.toFixed(2)} ${Y(y).toFixed(2)}) rotate(${((-yaw * 180) / Math.PI).toFixed(1)})`); } };
}
