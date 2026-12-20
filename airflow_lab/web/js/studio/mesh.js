// 3D shapes for Clip Studio: a small mesh builder, smooth "clay" bodies from
// blended capsules, 3D-model import (STL, OBJ, GLB, PLY) and the voxelizer
// that turns any of them into solver cells.
//
// A mesh: { pos, nrm: Float32Array (3 per vertex), col: Uint8Array (r, g, b, finish),
//           idx: Uint32Array, parts: [{ start, count, role, thin, zone }] }
// roles: ghost (solid to the air but not drawn), crack (a slit of k metres, not drawn),
// solid (closed body), shell (thin sheet), porous (leaves, mesh),
//        zone (invisible region of air: fan blades, flames, vents), look (drawn only)

export const FINISH = { matte: 0, glass: 1, metal: 2, glow: 3 };
const TAU = Math.PI * 2;
const rad = (d) => d * Math.PI / 180;
export const hex = (h) => { const v = parseInt(h.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };

// ---------- small matrix helpers (row-major 3x4) ----------
const ident = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
export function mul(a, b) {
  const o = new Array(12);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[4 * r + c] = a[4 * r] * b[c] + a[4 * r + 1] * b[4 + c] + a[4 * r + 2] * b[8 + c] + (c === 3 ? a[4 * r + 3] : 0);
  return o;
}
export const move = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
export const scaleM = (x, y = x, z = x) => [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0];
export function rot(axis, deg) {
  const c = Math.cos(rad(deg)), s = Math.sin(rad(deg));
  // y: 0 faces +z, 90 faces +x, matching the room planner
  return axis === 'x' ? [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0] : axis === 'y' ? [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0] : [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0];
}
const apply = (m, x, y, z) => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
const det3 = (m) => m[0] * (m[5] * m[10] - m[6] * m[9]) - m[1] * (m[4] * m[10] - m[6] * m[8]) + m[2] * (m[4] * m[9] - m[5] * m[8]);
function applyN(m, x, y, z) { // normals: inverse transpose, via cofactors
  const a = m[0], b = m[1], c = m[2], d = m[4], e = m[5], f = m[6], g = m[8], h = m[9], i = m[10];
  const nx = (e * i - f * h) * x + (f * g - d * i) * y + (d * h - e * g) * z;
  const ny = (c * h - b * i) * x + (a * i - c * g) * y + (b * g - a * h) * z;
  const nz = (b * f - c * e) * x + (c * d - a * f) * y + (a * e - b * d) * z;
  const s = (det3(m) < 0 ? -1 : 1) / (Math.hypot(nx, ny, nz) || 1);
  return [nx * s, ny * s, nz * s];
}

// ---------- builder ----------
export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; this.parts = []; this.m = ident(); this.stack = []; this.rgb = [200, 200, 205]; this.fin = 0; this.role = 'solid'; this.zoneName = null; this.k = 0; }
  color(h, finish = 'matte') { this.rgb = typeof h === 'string' ? hex(h) : h; this.fin = FINISH[finish]; return this; }
  // run fn with another role / transform, then go back
  as(role, fn, extra = {}) { const o = [this.role, this.zoneName, this.k]; this.role = role; this.zoneName = extra.zone ?? null; this.k = extra.k ?? 0; fn(this); [this.role, this.zoneName, this.k] = o; return this; }
  zone(name, fn) { return this.as('zone', fn, { zone: name }); }
  with(m, fn) { const o = this.m; this.m = mul(o, m); fn(this); this.m = o; return this; }
  at(x, y, z, fn, turn = 0) { return this.with(turn ? mul(move(x, y, z), rot('y', turn)) : move(x, y, z), fn); }
  mirrorX(fn) { fn(this, 1); return this.with(scaleM(-1, 1, 1), (b) => fn(b, -1)); }

  // verts: [x,y,z,nx,ny,nz]*, tris: index triples, outward counter-clockwise
  add(verts, tris, thin = Infinity) {
    const base = this.p.length / 3, flip = det3(this.m) < 0, start = this.i.length;
    for (let v = 0; v < verts.length; v += 6) {
      this.p.push(...apply(this.m, verts[v], verts[v + 1], verts[v + 2]));
      this.n.push(...applyN(this.m, verts[v + 3], verts[v + 4], verts[v + 5]));
      this.c.push(this.rgb[0], this.rgb[1], this.rgb[2], this.fin | (this.role === 'shell' ? 8 : 0));
    }
    for (let t = 0; t < tris.length; t += 3) flip ? this.i.push(base + tris[t], base + tris[t + 2], base + tris[t + 1]) : this.i.push(base + tris[t], base + tris[t + 1], base + tris[t + 2]);
    const s = Math.cbrt(Math.abs(det3(this.m)));
    const last = this.parts[this.parts.length - 1];
    const part = { start, count: this.i.length - start, role: this.role, zone: this.zoneName, k: this.k, thin: thin * s };
    if (last && last.role === part.role && last.zone === part.zone && last.k === part.k && last.thin === part.thin && last.start + last.count === start) last.count += part.count;
    else this.parts.push(part);
    return this;
  }

  // centre x,z; bottom y
  box(x, y, z, w, h, d) { return this.boxC(x, y + h / 2, z, w, h, d); }
  boxC(x, y, z, w, h, d) {
    const V = [], T = [], a = w / 2, b = h / 2, c = d / 2;
    const face = (n, u, v) => { const k = V.length / 6; for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) V.push(x + (n[0] + s * u[0] + t * v[0]) * a, y + (n[1] + s * u[1] + t * v[1]) * b, z + (n[2] + s * u[2] + t * v[2]) * c, ...n); T.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    face([1, 0, 0], [0, 0, -1], [0, 1, 0]); face([-1, 0, 0], [0, 0, 1], [0, 1, 0]); face([0, 1, 0], [1, 0, 0], [0, 0, -1]);
    face([0, -1, 0], [1, 0, 0], [0, 0, 1]); face([0, 0, 1], [1, 0, 0], [0, 1, 0]); face([0, 0, -1], [-1, 0, 0], [0, 1, 0]);
    return this.add(V, T, Math.min(w, h, d));
  }
  // box with rounded edges (r) by superellipse-like corner arcs: bottom at y
  rbox(x, y, z, w, h, d, r = 0.05, seg = 4) {
    r = Math.min(r, w / 2, h / 2, d / 2);
    const V = [], T = [], cy = y + h / 2, a = w / 2 - r, b = h / 2 - r, c = d / 2 - r;
    // a sphere pulled apart into eight corners
    const N = seg * 4, M = seg * 2;
    const ring = (j) => { const th = -Math.PI / 2 + Math.PI * Math.min(j, M) / M; return [Math.sin(th), Math.cos(th)]; };
    const rows = []; for (let j = 0; j <= M; j++) { rows.push([j, j <= M / 2 ? -1 : 1]); if (j === M / 2) rows.push([j, 1]); }
    const cols = []; for (let i = 0; i < N; i++) { const q = Math.floor(i / seg); cols.push([i, q]); if ((i + 1) % seg === 0) cols.push([i + 1, q]); }
    for (const [j, sy] of rows) for (const [i, q] of cols) {
      const [sn, cs] = ring(j), ph = TAU * i / N, nx = cs * Math.cos(ph), nz = cs * Math.sin(ph);
      const sx = q === 0 || q === 3 ? 1 : -1, sz = q < 2 ? 1 : -1;
      V.push(x + sx * a + r * nx, cy + sy * b + r * sn, z + sz * c + r * nz, nx, sn, nz);
    }
    const nc = cols.length;
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < nc; i++) { const p = j * nc + i, q = j * nc + (i + 1) % nc; T.push(p, p + nc, q + nc, p, q + nc, q); }
    for (const up of [-1, 1]) { const s = V.length / 6, yy = cy + up * h / 2; for (const [q, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) V.push(x + q * a, yy, z + t * c, 0, up, 0); up > 0 ? T.push(s, s + 2, s + 1, s, s + 3, s + 2) : T.push(s, s + 1, s + 2, s, s + 2, s + 3); }
    return this.add(V, T, Math.min(w, h, d));
  }
  // round body along y from a profile of [radius, y] points (bottom to top); closed at both ends if radius > 0
  lathe(x, y, z, prof, seg = 28, thin = null) {
    const V = [], T = []; const P = prof.map(([r, h]) => [Math.max(r, 0), h]);
    for (let k = 0; k < P.length - 1; k++) {
      const [r0, h0] = P[k], [r1, h1] = P[k + 1]; if (r0 === r1 && h0 === h1) continue;
      const dr = r1 - r0, dh = h1 - h0, l = Math.hypot(dr, dh), nr = dh / l, ny = -dr / l;
      // smooth between neighbouring slopes when the bend is gentle
      const nb = (j) => { if (j < 0 || j >= P.length - 1) return null; const a = P[j], b = P[j + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (!L) return null; const n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; return n[0] * nr + n[1] * ny > 0.6 ? n : null; };
      const n0 = nb(k - 1), n1 = nb(k + 1), avg = (n) => { if (!n) return [nr, ny]; const a = nr + n[0], b = ny + n[1], L = Math.hypot(a, b); return [a / L, b / L]; };
      const A = avg(n0), B = avg(n1), s = V.length / 6;
      for (let i = 0; i <= seg; i++) { const c = Math.cos(TAU * i / seg), q = Math.sin(TAU * i / seg); V.push(x + r0 * c, y + h0, z + r0 * q, A[0] * c, A[1], A[0] * q, x + r1 * c, y + h1, z + r1 * q, B[0] * c, B[1], B[0] * q); }
      for (let i = 0; i < seg; i++) { const a = s + 2 * i; if (r0 > 0) T.push(a, a + 1, a + 2); if (r1 > 0) T.push(a + 1, a + 3, a + 2); }
    }
    const cap = (r, h, up) => { if (r <= 0) return; const s = V.length / 6; V.push(x, y + h, z, 0, up, 0); for (let i = 0; i <= seg; i++) V.push(x + r * Math.cos(TAU * i / seg), y + h, z + r * Math.sin(TAU * i / seg), 0, up, 0); for (let i = 0; i < seg; i++) up > 0 ? T.push(s, s + i + 2, s + i + 1) : T.push(s, s + i + 1, s + i + 2); };
    if (thin === null) { cap(P[0][0], P[0][1], -1); cap(P[P.length - 1][0], P[P.length - 1][1], 1); }
    const rm = Math.max(...P.map(p => p[0])), hm = P[P.length - 1][1] - P[0][1];
    return this.add(V, T, thin ?? Math.min(2 * rm, Math.abs(hm)));
  }
  cyl(x, y, z, r, h, seg = 24) { return this.lathe(x, y, z, [[r, 0], [r, h]], seg); }
  cone(x, y, z, r0, r1, h, seg = 24) { return this.lathe(x, y, z, [[r0, 0], [r1, h]], seg); }
  // cylinder between two points
  rod(a, b, r, r2 = r, seg = 14) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...d) || 1e-6, y = d.map(v => v / L);
    const t = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let x = [t[1] * y[2] - t[2] * y[1], t[2] * y[0] - t[0] * y[2], t[0] * y[1] - t[1] * y[0]]; const l = Math.hypot(...x); x = x.map(v => v / l);
    const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    return this.with([x[0], y[0], z[0], a[0], x[1], y[1], z[1], a[1], x[2], y[2], z[2], a[2]], (q) => q.lathe(0, 0, 0, [[r, 0], [r2, L]], seg));
  }
  ball(x, y, z, rx, ry = rx, rz = rx, seg = 24) {
    const pr = []; const m = Math.max(8, seg >> 1); for (let j = 0; j <= m; j++) { const t = -Math.PI / 2 + Math.PI * j / m; pr.push([j === 0 || j === m ? 0 : Math.cos(t), Math.sin(t)]); }
    return this.with(mul(move(x, y, z), scaleM(rx, ry, rz)), (b) => b.lathe(0, 0, 0, pr, seg));
  }
  capsule(a, b, r, seg = 16) { this.rod(a, b, r, r, seg); this.ball(...a, r, r, r, seg); return this.ball(...b, r, r, r, seg); }
  // ring around the y axis
  torus(x, y, z, R, r, seg = 36, tube = 14) {
    const V = [], T = [];
    for (let i = 0; i <= seg; i++) for (let j = 0; j <= tube; j++) { const a = TAU * i / seg, b = TAU * j / tube, c = Math.cos(a), s = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b); V.push(x + (R + r * cb) * c, y + r * sb, z + (R + r * cb) * s, cb * c, sb, cb * s); }
    for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) { const p = i * (tube + 1) + j, q = p + tube + 1; T.push(p, p + 1, q + 1, p, q + 1, q); }
    return this.add(V, T, 2 * r);
  }
  // flat outline [[x, y], ...] (counter-clockwise) pushed out along z, centred on z
  prism(poly, z, depth) {
    const V = [], T = [], n = poly.length; let area = 0; for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const P = area < 0 ? [...poly].reverse() : poly, z0 = z - depth / 2, z1 = z + depth / 2;
    for (let i = 0; i < n; i++) { const a = P[i], b = P[(i + 1) % n], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l, s = V.length / 6; V.push(a[0], a[1], z1, nx, ny, 0, b[0], b[1], z1, nx, ny, 0, b[0], b[1], z0, nx, ny, 0, a[0], a[1], z0, nx, ny, 0); T.push(s, s + 2, s + 1, s, s + 3, s + 2); }
    const tri = earcut(P);
    for (const [zz, up] of [[z1, 1], [z0, -1]]) { const s = V.length / 6; for (const p of P) V.push(p[0], p[1], zz, 0, 0, up); for (const t of tri) up > 0 ? T.push(s + t[0], s + t[1], s + t[2]) : T.push(s + t[0], s + t[2], s + t[1]); }
    return this.add(V, T, depth);
  }
  // vehicle-like body: side outline [[z, y], ...] given a half-width at every outline point
  hull(poly, hw) {
    let area = 0; const n = poly.length; for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const P = area < 0 ? [...poly].reverse() : poly, w = P.map(([z, y]) => hw(z, y)), V = [], T = [];
    // sides are shaded from the slope of the half-width, so a tapering body looks smooth
    const gn = (p, sg) => { const e = 1e-2, y = p[1], z = p[2], gy = (hw(z, y + e) - hw(z, y - e)) / (2 * e), gz = (hw(z + e, y) - hw(z - e, y)) / (2 * e), k = 1 / Math.hypot(1, Math.min(Math.abs(gy), 1.5), Math.min(Math.abs(gz), 1.5)); return [sg * k, -Math.sign(gy) * Math.min(Math.abs(gy), 1.5) * k, -Math.sign(gz) * Math.min(Math.abs(gz), 1.5) * k]; };
    const cap = (a, b, c, sg) => { const s = V.length / 6; for (const p of [a, b, c]) V.push(...p, ...gn(p, sg)); T.push(s, s + 1, s + 2); };
    const tri = (a, b, c) => { const u = b.map((v, i) => v - a[i]), v = c.map((q, i) => q - a[i]); let m = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...m); if (l < 1e-12) return; m = m.map(q => q / l); const s = V.length / 6; V.push(...a, ...m, ...b, ...m, ...c, ...m); T.push(s, s + 1, s + 2); };
    const R = P.map(([z, y], i) => [w[i], y, z]), L = P.map(([z, y], i) => [-w[i], y, z]);
    for (const [a, b, c] of earcut(P)) { cap(R[a], R[c], R[b], 1); cap(L[a], L[b], L[c], -1); }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; tri(R[i], R[j], L[j]); tri(R[i], L[j], L[i]); }
    return this.add(V, T, 2 * Math.max(...w));
  }
  // one flat sheet, drawn from both sides: corners a, b, c, d
  sheet(a, b, c, d) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; n = n.map(q => q / l);
    const V = []; for (const p of [a, b, c, d]) V.push(...p, ...n); return this.add(V, [0, 1, 2, 0, 2, 3], 0);
  }
  // merge a finished mesh (clay bodies, imports)
  mesh(m, role = this.role) {
    const base = this.p.length / 3, start = this.i.length, flip = det3(this.m) < 0;
    for (let v = 0; v < m.pos.length; v += 3) { this.p.push(...apply(this.m, m.pos[v], m.pos[v + 1], m.pos[v + 2])); this.n.push(...applyN(this.m, m.nrm[v], m.nrm[v + 1], m.nrm[v + 2])); const c = v / 3 * 4; this.c.push(m.col[c], m.col[c + 1], m.col[c + 2], m.col[c + 3]); }
    for (let t = 0; t < m.idx.length; t += 3) flip ? this.i.push(base + m.idx[t], base + m.idx[t + 2], base + m.idx[t + 1]) : this.i.push(base + m.idx[t], base + m.idx[t + 1], base + m.idx[t + 2]);
    this.parts.push({ start, count: this.i.length - start, role, zone: this.zoneName, k: this.k, thin: Infinity });
    return this;
  }
  done() { return { pos: new Float32Array(this.p), nrm: new Float32Array(this.n), col: new Uint8Array(this.c), idx: new Uint32Array(this.i), parts: this.parts }; }
}

// ear clipping for simple polygons
function earcut(P) {
  const idx = P.map((_, i) => i), out = []; const cr = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]);
  let guard = 0;
  while (idx.length > 3 && guard++ < 5000) {
    let cut = false;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cr(a, b, c) <= 1e-12) continue;
      if (idx.some(q => q !== a && q !== b && q !== c && cr(a, b, q) >= 0 && cr(b, c, q) >= 0 && cr(c, a, q) >= 0)) continue;
      out.push([a, b, c]); idx.splice(i, 1); cut = true; break;
    }
    if (!cut) { idx.splice(0, 1); }
  }
  if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
  return out;
}

// ---------- clay: smooth bodies from blended balls and limbs ----------
// prims: { a, b?, r, r2?, s? (ellipsoid scale [x,y,z]), c: '#hex', k? (blend) }
// paint(x, y, z) may return a colour to override
export function clay(prims, { k = 0.06, res = 72, paint = null } = {}) {
  const P = prims.map(p => ({ a: p.a, b: p.b || p.a, r: p.r, r2: p.r2 ?? p.r, s: p.s || null, rgb: hex(p.c), k: p.k ?? k, cut: p.cut || false }));
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of P) if (!p.cut) for (const [q, r] of [[p.a, p.r], [p.b, p.r2]]) for (let c = 0; c < 3; c++) { const e = r * (p.s ? p.s[c] : 1); lo[c] = Math.min(lo[c], q[c] - e); hi[c] = Math.max(hi[c], q[c] + e); }
  const h = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / res, pad = 2 * h;
  for (let c = 0; c < 3; c++) { lo[c] -= pad; hi[c] += pad; }
  const N = [0, 1, 2].map(c => Math.ceil((hi[c] - lo[c]) / h) + 1);
  const one = (p, x, y, z) => {
    if (p.s) { const X = (x - p.a[0]) / p.s[0], Y = (y - p.a[1]) / p.s[1], Z = (z - p.a[2]) / p.s[2], l = Math.hypot(X, Y, Z), m = Math.min(p.s[0], p.s[1], p.s[2]); const g = Math.hypot(X / p.s[0], Y / p.s[1], Z / p.s[2]) || 1e-9; return l < 1e-6 ? -p.r * m : (l - p.r) * l / g; }
    const bx = p.b[0] - p.a[0], by = p.b[1] - p.a[1], bz = p.b[2] - p.a[2], qx = x - p.a[0], qy = y - p.a[1], qz = z - p.a[2], L = bx * bx + by * by + bz * bz;
    const t = L ? Math.max(0, Math.min(1, (qx * bx + qy * by + qz * bz) / L)) : 0;
    return Math.hypot(qx - t * bx, qy - t * by, qz - t * bz) - (p.r + t * (p.r2 - p.r));
  };
  const sdf = (x, y, z) => { let d = 1e9; for (const p of P) { const e = one(p, x, y, z); if (p.cut) { d = Math.max(d, -e); continue; } const m = p.k, q = Math.max(m - Math.abs(d - e), 0) / m; d = Math.min(d, e) - q * q * m * 0.25; } return d; };
  const F = new Float32Array(N[0] * N[1] * N[2]);
  for (let k2 = 0, c = 0; k2 < N[2]; k2++) for (let j = 0; j < N[1]; j++) for (let i = 0; i < N[0]; i++, c++) F[c] = sdf(lo[0] + i * h, lo[1] + j * h, lo[2] + k2 * h);
  // surface nets
  const vid = new Int32Array(F.length).fill(-1), pos = [], idx = []; const sx = 1, sy = N[0], sz = N[0] * N[1];
  const corner = [0, sx, sy, sx + sy, sz, sz + sx, sz + sy, sz + sx + sy], edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]], cp = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  for (let z = 0; z < N[2] - 1; z++) for (let y = 0; y < N[1] - 1; y++) for (let x = 0; x < N[0] - 1; x++) {
    const c = x + y * sy + z * sz; let n = 0, X = 0, Y = 0, Z = 0;
    for (const [a, b] of edges) { const fa = F[c + corner[a]], fb = F[c + corner[b]]; if ((fa < 0) === (fb < 0)) continue; const t = fa / (fa - fb); X += cp[a][0] + t * (cp[b][0] - cp[a][0]); Y += cp[a][1] + t * (cp[b][1] - cp[a][1]); Z += cp[a][2] + t * (cp[b][2] - cp[a][2]); n++; }
    if (n) { vid[c] = pos.length / 3; pos.push(lo[0] + (x + X / n) * h, lo[1] + (y + Y / n) * h, lo[2] + (z + Z / n) * h); }
  }
  for (let z = 1; z < N[2] - 1; z++) for (let y = 1; y < N[1] - 1; y++) for (let x = 1; x < N[0] - 1; x++) {
    const c = x + y * sy + z * sz, f0 = F[c];
    const quad = (d, u, v) => { const f1 = F[c + d]; if ((f0 < 0) === (f1 < 0)) return; const a = vid[c - u - v], b = vid[c - v], e = vid[c], g = vid[c - u]; if (a < 0 || b < 0 || e < 0 || g < 0) return; f0 < 0 ? idx.push(a, b, e, a, e, g) : idx.push(a, e, b, a, g, e); };
    quad(sx, sy, sz); quad(sy, sz, sx); quad(sz, sx, sy);
  }
  const nrm = new Float32Array(pos.length), col = new Uint8Array(pos.length / 3 * 4), e = h * 0.5;
  for (let v = 0; v < pos.length; v += 3) {
    const [x, y, z] = [pos[v], pos[v + 1], pos[v + 2]];
    const g = [sdf(x + e, y, z) - sdf(x - e, y, z), sdf(x, y + e, z) - sdf(x, y - e, z), sdf(x, y, z + e) - sdf(x, y, z - e)], l = Math.hypot(...g) || 1;
    nrm[v] = g[0] / l; nrm[v + 1] = g[1] / l; nrm[v + 2] = g[2] / l;
    let w = 0; const s = [0, 0, 0]; for (const p of P) { if (p.cut) continue; const q = Math.exp(-Math.max(one(p, x, y, z), 0) / (0.35 * p.k + 1e-4)) + 1e-9; w += q; for (let c = 0; c < 3; c++) s[c] += q * p.rgb[c]; }
    let rgb = s.map(q => q / w); const o = paint && paint(x, y, z, g.map(q => q / l)); if (o) rgb = hex(o);
    const c = v / 3 * 4; col[c] = rgb[0]; col[c + 1] = rgb[1]; col[c + 2] = rgb[2]; col[c + 3] = 0;
  }
  return { pos: new Float32Array(pos), nrm, col, idx: new Uint32Array(idx), parts: [{ start: 0, count: idx.length, role: 'solid', zone: null, k: 0, thin: Infinity }] };
}

// ---------- using meshes ----------
// turned and scaled alike in every direction: then surface directions simply turn along
const evenly = (m) => { const c = [0, 1, 2].map(k => [m[k], m[4 + k], m[8 + k]]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], l = dot(c[0], c[0]); return [dot(c[1], c[1]) - l, dot(c[2], c[2]) - l, dot(c[0], c[1]), dot(c[0], c[2]), dot(c[1], c[2])].every(v => Math.abs(v) < 1e-6 * l); };
export function transformed(mesh, m) {
  const pos = new Float32Array(mesh.pos.length), nrm = new Float32Array(mesh.nrm.length), flip = det3(m) < 0; let idx = mesh.idx;
  const P = mesh.pos, Q = mesh.nrm, k = !flip && evenly(m) ? 1 / Math.hypot(m[0], m[4], m[8]) : 0; // written out, because this runs while things are dragged
  for (let v = 0; v < pos.length; v += 3) {
    const x = P[v], y = P[v + 1], z = P[v + 2]; pos[v] = m[0] * x + m[1] * y + m[2] * z + m[3]; pos[v + 1] = m[4] * x + m[5] * y + m[6] * z + m[7]; pos[v + 2] = m[8] * x + m[9] * y + m[10] * z + m[11]; const a = Q[v], b = Q[v + 1], c = Q[v + 2];
    if (k) { nrm[v] = k * (m[0] * a + m[1] * b + m[2] * c); nrm[v + 1] = k * (m[4] * a + m[5] * b + m[6] * c); nrm[v + 2] = k * (m[8] * a + m[9] * b + m[10] * c); } else { const n = applyN(m, a, b, c); nrm[v] = n[0]; nrm[v + 1] = n[1]; nrm[v + 2] = n[2]; }
  }
  if (flip) { idx = new Uint32Array(mesh.idx); for (let t = 0; t < idx.length; t += 3) { const q = idx[t + 1]; idx[t + 1] = idx[t + 2]; idx[t + 2] = q; } }
  const s = Math.cbrt(Math.abs(det3(m)));
  return { ...mesh, pos, nrm, idx, parts: mesh.parts.map(p => ({ ...p, thin: p.thin * s })) };
}
export function bounds(mesh, skip = ['zone', 'look']) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of mesh.parts) { if (skip.includes(p.role)) continue; for (let t = p.start; t < p.start + p.count; t++) { const v = mesh.idx[t] * 3; for (let c = 0; c < 3; c++) { const q = mesh.pos[v + c]; if (q < lo[c]) lo[c] = q; if (q > hi[c]) hi[c] = q; } } }
  return { lo, hi, size: hi.map((v, c) => v - lo[c]) };
}

// ---------- voxelizer ----------
// Calls mark(cellIndex) for every cell whose centre is inside the closed surface
// formed by triangles [start, start+count): counts surface crossings along x, with
// direction, so overlapping bodies simply merge.
export function fillInside(mesh, start, count, g, mark) {
  const { nx, ny, nz, dx } = g, pos = mesh.pos, idx = mesh.idx; const rows = new Map();
  const jy = 1.37e-5 * dx, jz = 2.11e-5 * dx; // a hair off centre, so rays miss shared edges
  for (let t = start; t < start + count; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ay = pos[a + 1], az = pos[a + 2], by = pos[b + 1], bz = pos[b + 2], cy = pos[c + 1], cz = pos[c + 2];
    const area = (by - ay) * (cz - az) - (bz - az) * (cy - ay); if (Math.abs(area) < 1e-14) continue;
    const j0 = Math.max(1, Math.ceil(Math.min(ay, by, cy) / dx + 0.5 - 1e-3)), j1 = Math.min(ny - 2, Math.floor(Math.max(ay, by, cy) / dx + 0.5 + 1e-3));
    const k0 = Math.max(1, Math.ceil(Math.min(az, bz, cz) / dx + 0.5 - 1e-3)), k1 = Math.min(nz - 2, Math.floor(Math.max(az, bz, cz) / dx + 0.5 + 1e-3));
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) {
      const y = (j - 0.5) * dx + jy, z = (k - 0.5) * dx + jz;
      const w0 = ((by - y) * (cz - z) - (bz - z) * (cy - y)) / area, w1 = ((cy - y) * (az - z) - (cz - z) * (ay - y)) / area, w2 = 1 - w0 - w1;
      if (w0 < 0 || w1 < 0 || w2 < 0) continue;
      const x = w0 * pos[a] + w1 * pos[b] + w2 * pos[c], key = j + ny * k; let r = rows.get(key); if (!r) rows.set(key, r = []);
      r.push(x, area > 0 ? -1 : 1); // area > 0: the surface faces +x, so a +x ray leaves here
    }
  }
  for (const [key, r] of rows) {
    const j = key % ny, k = (key - j) / ny, hits = []; for (let i = 0; i < r.length; i += 2) hits.push([r[i], r[i + 1]]);
    hits.sort((p, q) => p[0] - q[0]); let w = 0;
    for (let i = 0; i < hits.length - 1; i++) { w += hits[i][1]; if (w > 0) { const i0 = Math.max(1, Math.ceil(hits[i][0] / dx + 0.5)), i1 = Math.min(nx - 2, Math.ceil(hits[i + 1][0] / dx + 0.5) - 1); for (let x = i0; x <= i1; x++) mark(x + nx * (j + ny * k)); } }
  }
}
// Cells a thin sheet passes through: one per column along its main direction, so it has no holes.
export function fillSheet(mesh, start, count, g, mark) {
  const N = [g.nx, g.ny, g.nz], S = [1, g.nx, g.nx * g.ny], dx = g.dx, pos = mesh.pos, idx = mesh.idx;
  for (let t = start; t < start + count; t += 3) {
    const A = idx[t] * 3, B = idx[t + 1] * 3, C = idx[t + 2] * 3, u = [0, 1, 2].map(c => pos[B + c] - pos[A + c]), v = [0, 1, 2].map(c => pos[C + c] - pos[A + c]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]].map(Math.abs);
    const top = Math.max(n[0], n[1], n[2]);
    for (let m = 0; m < 3; m++) { // also along a near-tied direction, or curved sheets get pinholes where the main direction changes
    if (n[m] < 0.7 * top) continue;
    const p = (m + 1) % 3, q = (m + 2) % 3;
    const area = u[p] * v[q] - u[q] * v[p]; if (Math.abs(area) < 1e-14) continue;
    const P = [A, B, C].map(i => pos[i + p]), Q = [A, B, C].map(i => pos[i + q]), M = [A, B, C].map(i => pos[i + m]);
    const p0 = Math.max(1, Math.ceil(Math.min(...P) / dx + 0.5 - 1e-3)), p1 = Math.min(N[p] - 2, Math.floor(Math.max(...P) / dx + 0.5 + 1e-3)), q0 = Math.max(1, Math.ceil(Math.min(...Q) / dx + 0.5 - 1e-3)), q1 = Math.min(N[q] - 2, Math.floor(Math.max(...Q) / dx + 0.5 + 1e-3));
    for (let b = q0; b <= q1; b++) for (let a = p0; a <= p1; a++) {
      const y = (a - 0.5) * dx, z = (b - 0.5) * dx;
      const w0 = ((P[1] - y) * (Q[2] - z) - (Q[1] - z) * (P[2] - y)) / area, w1 = ((P[2] - y) * (Q[0] - z) - (Q[2] - z) * (P[0] - y)) / area, w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const i = Math.floor((w0 * M[0] + w1 * M[1] + w2 * M[2]) / dx) + 1; if (i < 1 || i > N[m] - 2) continue;
      mark(i * S[m] + a * S[p] + b * S[q]);
    }
    }
  }
}
// Everything the surface encloses, even if it has small gaps or messy insides
// (scans, downloaded models): mark the surface, flood the outside, keep the rest.
export function fillSolid(mesh, start, count, g, mark) {
  const b = bounds({ ...mesh, parts: [{ start, count, role: 'solid' }] }), dx = g.dx;
  const lo = b.lo.map((v, c) => Math.max(1, Math.floor(v / dx))), hi = b.hi.map((v, c) => Math.min([g.nx, g.ny, g.nz][c] - 2, Math.ceil(v / dx) + 1));
  const M = lo.map((v, c) => hi[c] - v + 3); if (M.some(v => v < 3)) return; const m = new Uint8Array(M[0] * M[1] * M[2]); const key = (i, j, k) => i + M[0] * (j + M[1] * k);
  fillSheet(mesh, start, count, g, (c) => { const i = c % g.nx, j = Math.floor(c / g.nx) % g.ny, k = Math.floor(c / (g.nx * g.ny)); const x = i - lo[0] + 1, y = j - lo[1] + 1, z = k - lo[2] + 1; if (x > 0 && y > 0 && z > 0 && x < M[0] - 1 && y < M[1] - 1 && z < M[2] - 1) m[key(x, y, z)] = 1; });
  const st = [0]; m[0] = 2; const sy = M[0], sz = M[0] * M[1];
  while (st.length) { const c = st.pop(), x = c % sy, y = Math.floor(c / sy) % M[1], z = Math.floor(c / sz); const go = (n) => { if (m[n] === 0) { m[n] = 2; st.push(n); } }; if (x > 0) go(c - 1); if (x < M[0] - 1) go(c + 1); if (y > 0) go(c - sy); if (y < M[1] - 1) go(c + sy); if (z > 0) go(c - sz); if (z < M[2] - 1) go(c + sz); }
  for (let z = 1; z < M[2] - 1; z++) for (let y = 1; y < M[1] - 1; y++) for (let x = 1; x < M[0] - 1; x++) if (m[key(x, y, z)] !== 2) mark((x + lo[0] - 1) + g.nx * ((y + lo[1] - 1) + g.ny * (z + lo[2] - 1)));
}

// ---------- importing 3D models ----------
function finish(pos, idx, col, nrm, keep = false) { // keep: col's fourth byte is a finish (glass, metal, glow) to keep
  if (!nrm) { // area-weighted normals on welded positions, split at sharp edges by using face normals when far off
    const key = new Map(), w = new Uint32Array(pos.length / 3); for (let v = 0; v < w.length; v++) { const k = `${pos[3 * v].toFixed(5)},${pos[3 * v + 1].toFixed(5)},${pos[3 * v + 2].toFixed(5)}`; let q = key.get(k); if (q === undefined) key.set(k, q = v); w[v] = q; }
    const acc = new Float32Array(pos.length), P = [], N = [], C = [], I = [];
    const fn = (t) => { const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3, u = [0, 1, 2].map(i => pos[b + i] - pos[a + i]), v = [0, 1, 2].map(i => pos[c + i] - pos[a + i]); return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; };
    for (let t = 0; t < idx.length; t += 3) { const n = fn(t); for (let e = 0; e < 3; e++) for (let c = 0; c < 3; c++) acc[3 * w[idx[t + e]] + c] += n[c]; }
    for (let t = 0; t < idx.length; t += 3) { const f = fn(t), l = Math.hypot(...f) || 1; for (let e = 0; e < 3; e++) { const v = idx[t + e], q = 3 * w[v], L = Math.hypot(acc[q], acc[q + 1], acc[q + 2]) || 1; let n = [acc[q] / L, acc[q + 1] / L, acc[q + 2] / L]; if ((n[0] * f[0] + n[1] * f[1] + n[2] * f[2]) / l < 0.6) n = f.map(x => x / l); P.push(pos[3 * v], pos[3 * v + 1], pos[3 * v + 2]); N.push(...n); C.push(...(col ? [col[4 * v], col[4 * v + 1], col[4 * v + 2], keep ? col[4 * v + 3] : 0] : [196, 200, 208, 0])); I.push(I.length); } }
    return { pos: new Float32Array(P), nrm: new Float32Array(N), col: new Uint8Array(C), idx: new Uint32Array(I), parts: [{ start: 0, count: I.length, role: 'solid', zone: null, k: 0, thin: Infinity, messy: true }] };
  }
  if (!col) { col = new Uint8Array(pos.length / 3 * 4); for (let i = 0; i < col.length; i += 4) { col[i] = 196; col[i + 1] = 200; col[i + 2] = 208; } }
  return { pos, nrm, col, idx, parts: [{ start: 0, count: idx.length, role: 'solid', zone: null, k: 0, thin: Infinity, messy: true }] };
}
function readSTL(buf) {
  const dv = new DataView(buf), n = buf.byteLength >= 84 ? dv.getUint32(80, true) : 0;
  if (buf.byteLength === 84 + 50 * n) { const pos = new Float32Array(9 * n); for (let t = 0; t < n; t++) for (let i = 0; i < 9; i++) pos[9 * t + i] = dv.getFloat32(84 + 50 * t + 12 + 4 * i, true); return [pos, Uint32Array.from({ length: 3 * n }, (_, i) => i)]; }
  const pos = []; for (const m of new TextDecoder().decode(buf).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) pos.push(+m[1], +m[2], +m[3]);
  return [new Float32Array(pos), Uint32Array.from({ length: pos.length / 3 }, (_, i) => i)];
}
function readOBJ(text) {
  const V = [], C = [], idx = []; let hasC = false;
  for (const line of text.split('\n')) {
    if (line.startsWith('v ')) { const f = line.trim().split(/\s+/).slice(1).map(Number); V.push(f[0], f[1], f[2]); if (f.length >= 6) { hasC = true; const s = Math.max(f[3], f[4], f[5]) > 1.01 ? 1 : 255; C.push(f[3] * s, f[4] * s, f[5] * s, 0); } else C.push(196, 200, 208, 0); }
    else if (line.startsWith('f ')) { const f = line.trim().split(/\s+/).slice(1).map(s => { const i = parseInt(s, 10); return i < 0 ? V.length / 3 + i : i - 1; }); for (let i = 1; i < f.length - 1; i++) idx.push(f[0], f[i], f[i + 1]); }
  }
  return [new Float32Array(V), new Uint32Array(idx), hasC ? new Uint8Array(C) : null];
}
function readPLY(buf) {
  const head = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 8192))), end = head.indexOf('end_header'); if (end < 0) throw new Error('not a PLY file');
  const at = head.indexOf('\n', end) + 1, fmt = /format (\S+)/.exec(head)[1], els = []; for (const l of head.slice(0, end).split('\n')) { const f = l.trim().split(/\s+/); if (f[0] === 'element') els.push({ name: f[1], n: +f[2], props: [] }); else if (f[0] === 'property') els[els.length - 1].props.push(f[1] === 'list' ? { list: f[2], type: f[3], name: f[4] } : { type: f[1], name: f[2] }); }
  const le = fmt !== 'binary_big_endian', dv = new DataView(buf); let o = at; const T = { char: ['getInt8', 1], int8: ['getInt8', 1], uchar: ['getUint8', 1], uint8: ['getUint8', 1], short: ['getInt16', 2], int16: ['getInt16', 2], ushort: ['getUint16', 2], uint16: ['getUint16', 2], int: ['getInt32', 4], int32: ['getInt32', 4], uint: ['getUint32', 4], uint32: ['getUint32', 4], float: ['getFloat32', 4], float32: ['getFloat32', 4], double: ['getFloat64', 8], float64: ['getFloat64', 8] };
  const words = fmt === 'ascii' ? new TextDecoder().decode(new Uint8Array(buf, at)).split(/\s+/) : null; let wi = words && words[0] === '' ? 1 : 0; const rd = (t) => { if (words) return +words[wi++]; const [f, s] = T[t], v = dv[f](o, le); o += s; return v; };
  const V = [], C = [], idx = []; let hasC = false;
  for (const e of els) for (let i = 0; i < e.n; i++) { const r = {}; for (const p of e.props) { if (p.list) { const n = rd(p.list), a = []; for (let q = 0; q < n; q++) a.push(rd(p.type)); r[p.name] = a; } else r[p.name] = rd(p.type); } if (e.name === 'vertex') { V.push(r.x, r.y, r.z); if (r.red !== undefined) { hasC = true; C.push(r.red, r.green, r.blue, 0); } } else if (e.name === 'face') { const f = r.vertex_indices || r.vertex_index || []; for (let q = 1; q < f.length - 1; q++) idx.push(f[0], f[q], f[q + 1]); } }
  if (!idx.length) throw new Error('This PLY file has points but no surface. Export it as a mesh.');
  return [new Float32Array(V), new Uint32Array(idx), hasC ? new Uint8Array(C) : null];
}
// decodeImage(Uint8Array, mime) -> { width, height, data } lets scans keep their photo colours
async function readGLB(buf, decodeImage) {
  const dv = new DataView(buf); let json, bin = null;
  if (dv.getUint32(0, true) === 0x46546c67) { let o = 12; while (o < buf.byteLength) { const n = dv.getUint32(o, true), t = dv.getUint32(o + 4, true); if (t === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, o + 8, n))); else if (t === 0x004e4942) bin = new Uint8Array(buf, o + 8, n); o += 8 + n; } }
  else json = JSON.parse(new TextDecoder().decode(buf));
  const used = json.extensionsRequired || []; if (used.some(e => /draco|meshopt/i.test(e))) throw new Error('This model is compressed (Draco or Meshopt). Export it again without compression.');
  const buffers = (json.buffers || []).map((b, i) => { if (!b.uri) return bin; const m = /^data:.*?;base64,(.*)$/.exec(b.uri); if (!m) throw new Error('This .gltf keeps its data in a separate file. Export a single .glb instead.'); return Uint8Array.from(atob(m[1]), c => c.charCodeAt(0)); });
  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const acc = (i) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], A = CT[a.componentType], n = NC[a.type], bpe = A.BYTES_PER_ELEMENT, st = v.byteStride || n * bpe, src = buffers[v.buffer], base = src.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), out = new Float32Array(a.count * n), d = new DataView(src.buffer); const get = { 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }[a.componentType], nrm = a.normalized ? { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType] || 1 : 1; for (let e = 0; e < a.count; e++) for (let c = 0; c < n; c++) out[e * n + c] = d[get](base + e * st + c * bpe, true) / nrm; return out; };
  const images = new Map(); const img = async (ti) => { if (ti === undefined || !decodeImage) return null; const im = json.images?.[json.textures?.[ti]?.source]; if (!im) return null; if (!images.has(im)) { let d = null; try { const bytes = im.bufferView !== undefined ? (() => { const v = json.bufferViews[im.bufferView], b = buffers[v.buffer]; return b.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); })() : Uint8Array.from(atob(im.uri.split(',')[1]), c => c.charCodeAt(0)); d = await decodeImage(bytes, im.mimeType || 'image/png'); } catch { d = null; } images.set(im, d); } return images.get(im); };
  const m4 = (a, b) => { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[4 * c + r] += a[4 * k + r] * b[4 * c + k]; return o; };
  const local = (n) => { if (n.matrix) return n.matrix; const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0]; return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0, 2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, ...t, 1]; };
  const P = [], C = [], I = []; const I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const walk = async (ni, M) => {
    const n = json.nodes[ni], W = m4(M, local(n));
    if (n.mesh !== undefined) for (const pr of json.meshes[n.mesh].primitives) {
      if ((pr.mode ?? 4) !== 4) continue; const p = acc(pr.attributes.POSITION), base = P.length / 3, mt = json.materials?.[pr.material]?.pbrMetallicRoughness || {}, f = mt.baseColorFactor || [1, 1, 1, 1];
      const vc = pr.attributes.COLOR_0 !== undefined ? acc(pr.attributes.COLOR_0) : null, vn = vc ? NC[json.accessors[pr.attributes.COLOR_0].type] : 0, uv = pr.attributes.TEXCOORD_0 !== undefined ? acc(pr.attributes.TEXCOORD_0) : null, tex = uv ? await img(mt.baseColorTexture?.index) : null;
      const srgb = (v) => 255 * Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2);
      for (let v = 0; v < p.length / 3; v++) { const [x, y, z] = [p[3 * v], p[3 * v + 1], p[3 * v + 2]]; P.push(W[0] * x + W[4] * y + W[8] * z + W[12], W[1] * x + W[5] * y + W[9] * z + W[13], W[2] * x + W[6] * y + W[10] * z + W[14]); let c = [srgb(f[0]), srgb(f[1]), srgb(f[2])]; if (vc) c = c.map((q, i) => q * Math.pow(Math.max(vc[vn * v + i], 0), 1 / 2.2)); if (tex) { const wr = (q) => q - Math.floor(q), tx = Math.min(tex.width - 1, Math.floor(wr(uv[2 * v]) * tex.width)), ty = Math.min(tex.height - 1, Math.floor(wr(uv[2 * v + 1]) * tex.height)), o = 4 * (tx + tex.width * ty); c = c.map((q, i) => q * tex.data[o + i] / 255); } C.push(c[0], c[1], c[2], 0); }
      if (pr.indices !== undefined) for (const q of acc(pr.indices)) I.push(base + q); else for (let v = 0; v < p.length / 3; v++) I.push(base + v);
    }
    for (const c of n.children || []) await walk(c, W);
  };
  const sc = json.scenes?.[json.scene || 0]; for (const n of sc ? sc.nodes : json.nodes.map((_, i) => i)) await walk(n, I4);
  if (!I.length) throw new Error('No surfaces found in this model.');
  return [new Float32Array(P), new Uint32Array(I), new Uint8Array(C)];
}
// Read a model file. Result stands on the floor, centred, longest side `size` metres (or its own size when that is plausible).
// A thing from the library (made by tools/things/pack.py, "AFT2"): corners on a 14-bit grid inside
// the box, stored as differences; colours (with the finish) as differences; and each triangle's
// corners as how far back they are from the newest corner so far. Feet on the floor, centred.
export function unpackThing(buf) {
  const u = new Uint8Array(buf), dv = new DataView(buf); if (u.length < 36 || dv.getUint32(0, true) !== 0x32544641) throw new Error('not a library shape');
  const n = dv.getUint32(4, true), m = dv.getUint32(8, true), lo = [0, 1, 2].map(i => dv.getFloat32(12 + 4 * i, true)), hi = [0, 1, 2].map(i => dv.getFloat32(24 + 4 * i, true)), nb = n < 32768 ? 2 : 3;
  if (u.length < 36 + 10 * n + 3 * nb * m) throw new Error('library shape cut short');
  const pos = new Float32Array(3 * n), col = new Uint8Array(4 * n), idx = new Uint32Array(3 * m); let p = 36;
  for (let a = 0; a < 3; a++) { const k = (hi[a] - lo[a]) / 16383; let q = 0; for (let v = 0; v < n; v++) { const z = u[p + v] | u[p + n + v] << 8; q += (z >>> 1) ^ -(z & 1); pos[3 * v + a] = lo[a] + q * k; } p += 2 * n; }
  for (let c = 0; c < 4; c++) { let q = 0; for (let v = 0; v < n; v++) { q = (q + u[p + v]) & 255; col[4 * v + c] = q; } p += n; }
  let top = 0; for (let t = 0; t < m; t++) for (let e = 0; e < 3; e++) { let w = 0; for (let b = 0; b < nb; b++) w |= u[p + (3 * b + e) * m + t] << (8 * b); const x = top - ((w >>> 1) ^ -(w & 1)); if (x < 0 || x >= n) throw new Error('library shape is damaged'); idx[3 * t + e] = x; if (x >= top) top = x + 1; }
  const mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]; for (let v = 0; v < pos.length; v++) pos[v] -= mid[v % 3];
  const mesh = finish(pos, idx, col, null, true); mesh.size = hi.map((v, c) => v - lo[c]); return mesh;
}
export async function importModel(name, buf, { decodeImage = null, up = null, size = null, maxTris = 400000 } = {}) {
  const ext = name.toLowerCase().split('.').pop(); let r;
  if (ext === 'stl') r = readSTL(buf); else if (ext === 'obj') r = readOBJ(new TextDecoder().decode(buf)); else if (ext === 'ply') r = readPLY(buf); else if (ext === 'glb' || ext === 'gltf') r = await readGLB(buf, decodeImage);
  else throw new Error('Use an STL, OBJ, PLY or GLB file.');
  let [pos, idx, col] = r; if (!idx.length) throw new Error('No surfaces found in this model.');
  if (idx.length / 3 > maxTris) [pos, idx, col] = thin(pos, idx, col, maxTris);
  const zUp = up ? up === 'z' : ext === 'stl'; // 3D-printing files usually have z up
  if (zUp) for (let v = 0; v < pos.length; v += 3) { const y = pos[v + 1]; pos[v + 1] = pos[v + 2]; pos[v + 2] = -y; }
  const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30]; for (let v = 0; v < pos.length; v++) { const c = v % 3; if (pos[v] < lo[c]) lo[c] = pos[v]; if (pos[v] > hi[c]) hi[c] = pos[v]; }
  const big = Math.max(...hi.map((v, c) => v - lo[c])) || 1; const real = big >= 0.05 && big <= 60; const s = size ? size / big : real ? 1 : 2 / big;
  for (let v = 0; v < pos.length; v += 3) { pos[v] = (pos[v] - (lo[0] + hi[0]) / 2) * s; pos[v + 1] = (pos[v + 1] - lo[1]) * s; pos[v + 2] = (pos[v + 2] - (lo[2] + hi[2]) / 2) * s; }
  const mesh = finish(pos, idx, col, null); mesh.size = hi.map((v, c) => (v - lo[c]) * s); mesh.guessed = !size && !real; return mesh;
}
// Merge vertices on a coarse lattice until there are few enough triangles.
function thin(pos, idx, col, maxTris) {
  const lo = [1e30, 1e30, 1e30], hi = [-1e30, -1e30, -1e30]; for (let v = 0; v < pos.length; v++) { const c = v % 3; if (pos[v] < lo[c]) lo[c] = pos[v]; if (pos[v] > hi[c]) hi[c] = pos[v]; }
  const big = Math.max(...hi.map((v, c) => v - lo[c]));
  for (let res = 512; res >= 48; res = Math.floor(res * 0.75)) {
    const h = big / res, map = new Map(), P = [], C = [], n = [], w = new Uint32Array(pos.length / 3);
    for (let v = 0; v < w.length; v++) { const k = Math.floor((pos[3 * v] - lo[0]) / h) + 2048 * (Math.floor((pos[3 * v + 1] - lo[1]) / h) + 2048 * Math.floor((pos[3 * v + 2] - lo[2]) / h)); let q = map.get(k); if (q === undefined) { map.set(k, q = n.length); n.push(0); P.push(0, 0, 0); C.push(0, 0, 0, 0); } w[v] = q; n[q]++; for (let c = 0; c < 3; c++) { P[3 * q + c] += pos[3 * v + c]; if (col) C[4 * q + c] += col[4 * v + c]; } }
    const I = []; for (let t = 0; t < idx.length; t += 3) { const a = w[idx[t]], b = w[idx[t + 1]], c = w[idx[t + 2]]; if (a !== b && b !== c && a !== c) I.push(a, b, c); }
    if (I.length / 3 <= maxTris || res < 64) { n.forEach((m, q) => { for (let c = 0; c < 3; c++) { P[3 * q + c] /= m; C[4 * q + c] /= m; } }); return [new Float32Array(P), new Uint32Array(I), col ? new Uint8Array(C) : null]; }
  }
  return [pos, idx, col];
}
