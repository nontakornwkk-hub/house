import * as THREE from 'three';

const X0 = -1.85, Y0 = -9.4, W = 146, H = 356, C = 0.1;
const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
const box = new THREE.Box3(), seg = new THREE.Line3(), a = new THREE.Vector3(), b = new THREE.Vector3();

/** ตารางพื้นที่เดินได้ สร้างจากโมเดลจริง ใช้หาเส้นทางผ่านประตูโดยไม่ทะลุผนัง */
export class Nav {
  constructor(bvh) { this.bvh = bvh; this.h = new Float32Array(W * H).fill(NaN); this.d = new Float32Array(W * H); this.i = 0; this.ready = false; }
  ground(x, z, from = 2.0) { ray.origin.set(x, from, z); const hit = this.bvh.raycastFirst(ray, THREE.DoubleSide); return hit ? hit.point.y : null; }
  blocked(x, y, z, r = 0.19) {
    seg.start.set(x, y + 0.36 + r, z); seg.end.set(x, y + 1.6 - r, z); box.setFromPoints([seg.start, seg.end]).expandByScalar(r);
    return this.bvh.shapecast({ intersectsBounds: (q) => q.intersectsBox(box), intersectsTriangle: (t) => t.closestPointToSegment(seg, a, b) < r });
  }
  /** ทำทีละช่วงสั้น ๆ เพื่อไม่ให้ภาพกระตุก */
  build(ms = 6) {
    if (this.ready) return true;
    const t = performance.now();
    while (this.i < W * H) {
      const k = this.i++; const x = X0 + (k % W) * C, y = Y0 + Math.floor(k / W) * C;
      const g = this.ground(x, -y) ?? (y < -5 ? 0 : null);
      if (g !== null && g < 0.46 && !this.blocked(x, g, -y)) this.h[k] = g;
      if (performance.now() - t > ms) return false;
    }
    // ระยะห่างจากสิ่งกีดขวาง ทำให้เส้นทางอยู่กลางช่องประตู
    const d = this.d; for (let k = 0; k < d.length; k++) d[k] = Number.isNaN(this.h[k]) ? 0 : 12;
    const rel = (k, j, c) => { if (d[j] + c < d[k]) d[k] = d[j] + c; };
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const k = y * W + x; rel(k, k - 1, 1); rel(k, k - W, 1); rel(k, k - W - 1, 1.4); rel(k, k - W + 1, 1.4); }
    for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) { const k = y * W + x; rel(k, k + 1, 1); rel(k, k + W, 1); rel(k, k + W + 1, 1.4); rel(k, k + W - 1, 1.4); }
    return (this.ready = true);
  }
  cell(x, y) { const i = Math.round((x - X0) / C), j = Math.round((y - Y0) / C); return i < 0 || j < 0 || i >= W || j >= H ? -1 : j * W + i; }
  near(x, y, max = 9) {
    const k = this.cell(x, y); if (k >= 0 && !Number.isNaN(this.h[k])) return k;
    let best = -1, bd = 1e9; const ci = Math.round((x - X0) / C), cj = Math.round((y - Y0) / C);
    for (let j = Math.max(0, cj - max); j <= Math.min(H - 1, cj + max); j++) for (let i = Math.max(0, ci - max); i <= Math.min(W - 1, ci + max); i++) { const q = j * W + i, e = (i - ci) ** 2 + (j - cj) ** 2; if (!Number.isNaN(this.h[q]) && e < bd) { bd = e; best = q; } }
    return best;
  }
  /** A* แล้วดึงเส้นให้ตรง คืนจุดเป็นพิกัดแปลน */
  path(x0, y0, x1, y1) {
    this.build(1e9);
    const s = this.near(x0, y0), g = this.near(x1, y1); if (s < 0 || g < 0) return null;
    const gx = g % W, gy = (g / W) | 0, G = new Float32Array(W * H).fill(Infinity), P = new Int32Array(W * H).fill(-1), done = new Uint8Array(W * H);
    const heap = [], F = []; const push = (k, v) => { let i = heap.length; heap.push(k); F.push(v); while (i) { const p = (i - 1) >> 1; if (F[p] <= F[i]) break; [F[p], F[i]] = [F[i], F[p]]; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const r = heap[0], lk = heap.pop(), lf = F.pop(); if (heap.length) { heap[0] = lk; F[0] = lf; let i = 0; for (;;) { let m = i; const l = 2 * i + 1; if (l < F.length && F[l] < F[m]) m = l; if (l + 1 < F.length && F[l + 1] < F[m]) m = l + 1; if (m === i) break; [F[m], F[i]] = [F[i], F[m]]; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return r; };
    G[s] = 0; push(s, 0);
    while (heap.length) {
      const k = pop(); if (k === g) break; if (done[k]) continue; done[k] = 1; const kx = k % W, ky = (k / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue; const nx = kx + dx, ny = ky + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const q = ny * W + nx;
        if (done[q] || Number.isNaN(this.h[q]) || Math.abs(this.h[q] - this.h[k]) > 0.26) continue;
        if (dx && dy && (Number.isNaN(this.h[ky * W + nx]) || Number.isNaN(this.h[ny * W + kx]))) continue;
        const c = G[k] + Math.hypot(dx, dy) * (1 + 3.2 / (1 + this.d[q])); if (c < G[q]) { G[q] = c; P[q] = k; push(q, c + Math.hypot(nx - gx, ny - gy)); }
      }
    }
    if (P[g] < 0 && g !== s) return null;
    const cells = []; for (let k = g; k >= 0; k = P[k]) cells.unshift(k);
    const pts = cells.map((k) => new THREE.Vector2(X0 + (k % W) * C, Y0 + ((k / W) | 0) * C));
    const out = [pts[0]]; let i = 0;
    while (i < pts.length - 1) { let j = Math.min(pts.length - 1, i + 45); while (j > i + 1 && !this.clear(pts[i], pts[j], cells, i, j)) j--; out.push(pts[j]); i = j; }
    let c = out; for (let n = 0; n < 3; n++) { const r = [c[0]]; for (let m = 0; m < c.length - 1; m++) { const p = c[m], q = c[m + 1], L = p.distanceTo(q), t = Math.min(0.25, 0.55 / Math.max(L, 0.01)); r.push(p.clone().lerp(q, t), p.clone().lerp(q, 1 - t)); } r.push(c.at(-1)); c = r; }
    return c;
  }
  clear(p, q, cells, i, j) {
    let m = 12; for (let k = i; k <= j; k++) m = Math.min(m, this.d[cells[k]]); const need = Math.min(2, m);
    const n = Math.ceil(p.distanceTo(q) / 0.07); let ph = null;
    for (let k = 0; k <= n; k++) { const c = this.cell(p.x + ((q.x - p.x) * k) / n, p.y + ((q.y - p.y) * k) / n); const h = this.h[c]; if (c < 0 || Number.isNaN(h) || this.d[c] < need || (ph !== null && Math.abs(h - ph) > 0.26)) return false; ph = h; }
    return true;
  }
}
