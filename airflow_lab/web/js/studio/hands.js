// The mouse in the 3D picture: point at anything that can be placed (things, people, windows
// and doors, the measuring point, the sheet, arrows and emoji) and drag it. A yellow dot turns,
// an arrow lifts, corner dots resize an opening. Dragging nothing turns the camera.
//
// Things are named by their id. The rest: '@point', '@open:0' (first window or door), '@sheet',
// '@pin:0' (first arrow, emoji, circle or name tag).

import { blows } from './placing.js';
import { stickerShape } from './extras.js';
import { font } from './frame.js';
import { pointIn, pointOf } from './scene.js';
import { STICKERS } from './looks.js';

const UNSEEN = new Set(['zone', 'ghost', 'crack']), YELLOW = '#ffcf3f', NEAR = 16;
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], add = (a, b, k) => a.map((v, i) => v + k * b[i]), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), mid = (b) => b.lo.map((v, a) => (v + b.hi[a]) / 2);
export const openingOf = (sel) => (sel?.startsWith?.('@open:') ? +sel.slice(6) : -1), pinOf = (sel) => (sel?.startsWith?.('@pin:') ? +sel.slice(5) : -1);

// ---------- rays ----------
export function rayBox(r, lo, hi) { let t0 = 0, t1 = 1e9, face = -1; for (let a = 0; a < 3; a++) { const d = r.d[a]; if (Math.abs(d) < 1e-12) { if (r.o[a] < lo[a] || r.o[a] > hi[a]) return null; continue; } let n = (lo[a] - r.o[a]) / d, f = (hi[a] - r.o[a]) / d; if (n > f) [n, f] = [f, n]; if (n > t0) t0 = n; if (f < t1) { t1 = f; face = a; } } return t0 <= t1 ? { t0, t1, face } : null; }
// distance along the ray to the first triangle it meets, or null
export function rayMesh(r, mesh) {
  const { pos, idx } = mesh, [ox, oy, oz] = r.o, [dx, dy, dz] = r.d; let best = 1e9;
  for (const p of mesh.parts) { if (UNSEEN.has(p.role)) continue; for (let i = p.start; i < p.start + p.count; i += 3) {
    const a = 3 * idx[i], b = 3 * idx[i + 1], c = 3 * idx[i + 2], ax = pos[a], ay = pos[a + 1], az = pos[a + 2], e1x = pos[b] - ax, e1y = pos[b + 1] - ay, e1z = pos[b + 2] - az, e2x = pos[c] - ax, e2y = pos[c + 1] - ay, e2z = pos[c + 2] - az;
    const px = dy * e2z - dz * e2y, py = dz * e2x - dx * e2z, pz = dx * e2y - dy * e2x, det = e1x * px + e1y * py + e1z * pz; if (det > -1e-14 && det < 1e-14) continue; const k = 1 / det, tx = ox - ax, ty = oy - ay, tz = oz - az, u = (tx * px + ty * py + tz * pz) * k; if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (dx * qx + dy * qy + dz * qz) * k; if (v < 0 || u + v > 1) continue; const t = (e2x * qx + e2y * qy + e2z * qz) * k; if (t > 0 && t < best) best = t;
  } } return best < 1e9 ? best : null;
}
const onPlane = (r, a, at) => { const t = (at - r.o[a]) / r.d[a]; return Number.isFinite(t) && t > 0 ? add(r.o, r.d, t) : null; }; // where the ray crosses x, y or z = at
// the place on the line p + s * e that comes closest to the ray
const onLine = (r, p, e) => { const w = sub(p, r.o), a = dot(e, e), b = dot(e, r.d), c = dot(r.d, r.d), d = dot(e, w), f = dot(r.d, w), q = a * c - b * b; return Math.abs(q) < 1e-9 ? 0 : (b * f - c * d) / q; };

// ---------- openings on the walls ----------
export const WALLS = { left: [0, 0], right: [0, 1], back: [2, 0], front: [2, 1], ceiling: [1, 1] };
// Put an opening with its middle at a point (room metres) on a wall: patch for the scene.
export function onWall(o, wall, p, size, snap) {
  const [a] = WALLS[wall], c = a === 0 ? 2 : 0, len = size[c], w = Math.min(o.w, len); if (wall === 'ceiling') return { wall, at: snap(clamp(p[0], w / 2, size[0] - w / 2)), y: snap(clamp(p[2], o.h / 2, size[2] - o.h / 2)) };
  return { wall, at: +clamp(snap(p[c]), w / 2, len - w / 2).toFixed(3), y: o.kind === 'door' ? o.y : +clamp(snap(p[1] - o.h / 2), 0, Math.max(0, size[1] - o.h)).toFixed(3) };
}

export class Hands {
  // on: { select(sel, side), change(sel, patch, side, done, free), cancel(sel), orbit(dx, dy, done), zoom(f), area(page) }
  constructor(view, over, on) {
    this.view = view; this.over = over; this.on = on; this.D = null; this.sel = null; this.side = 0; this.hot = null; this.spot = null; this.drag = null; this.off = false;
    let next = null; const later = (e) => { const first = !next; next = e; if (first) requestAnimationFrame(() => { const q = next; next = null; if (q && this.D) this.moved(q); }); };
    view.addEventListener('pointerdown', (e) => { if (this.off || !this.D || e.button > 2) return; if (this.drag?.sticky) { next = null; this.moved(e); this.finish(); e.preventDefault(); return; } view.setPointerCapture(e.pointerId); this.down(e); });
    view.addEventListener('pointermove', (e) => { if (!this.off && this.D) later(e); });
    view.addEventListener('pointerup', (e) => { if (this.drag && !this.drag.sticky) { next = null; this.moved(e); this.finish(); } });
    view.addEventListener('pointercancel', () => { if (this.drag && !this.drag.sticky) { const d = this.drag; this.drag = null; if (d.sel) this.on.cancel(d.sel); } });
    view.addEventListener('pointerleave', () => { if (!this.drag && (this.hot || this.spot)) { this.hot = this.spot = null; this.draw(); } });
    view.addEventListener('contextmenu', (e) => e.preventDefault());
    view.addEventListener('wheel', (e) => { if (this.off || !this.D) return; e.preventDefault(); this.on.zoom(e.deltaY > 0 ? 0.93 : 1.07); }, { passive: false });
  }
  show(D, sel) { this.D = D; this.sel = sel; if (this.side >= D.sides.length) this.side = 0; this.draw(); }

  // ---------- from the screen into the room ----------
  at(e) { const r = this.view.getBoundingClientRect(), L = this.D.L; return [(e.clientX - r.left) / r.width * L.W, (e.clientY - r.top) / r.height * L.H, r.width / L.W]; } // place in the picture, screen pixels per unit
  sideAt(X, Y) { return this.D.sides.findIndex(({ eye: q }) => q && X >= q.x && X <= q.x + q.w && Y >= q.y && Y <= q.y + q.h); }
  ray(i, X, Y) { const { cam, x, y, w, h } = this.D.sides[i].eye, u = 2 * (X - x) / w - 1, v = 1 - 2 * (Y - y) / h, m = cam.inv, un = (z) => { const q = [0, 1, 2, 3].map(r => m[r] * u + m[4 + r] * v + m[8 + r] * z + m[12 + r]); return [q[0] / q[3], q[1] / q[3], q[2] / q[3]]; }, o = un(0), d = sub(un(1), o), l = Math.hypot(...d); return { o, d: d.map(v => v / l) }; }
  px(i, p) { const { cam, x, y, w, h, pw, ph } = this.D.sides[i].eye, q = cam.project(p); return [x + q[0] / pw * w, y + q[1] / ph * h]; }
  hidden(i, wall) { const [a, s] = WALLS[wall]; return (s ? 1 : -1) * this.D.sides[i].eye.cam.dir[a] >= 0.08; } // walls between us and the room are not drawn
  thing(i, id = this.sel) { return this.D.sides[i]?.b.set.placed.find(q => q.t.id === id) || null; }

  // ---------- the words, the clock, the numbers: a click opens the page where they are changed ----------
  areas() {
    const D = this.D, L = D.L, s = D.scene, out = [], put = (page, tag, x, y, w, h) => out.push({ page, tag, x, y, w, h }); if (!L || !s) return out; if (L.title.h) put('words', 'Change the words', L.title.x, L.title.y, L.title.w, L.title.h); const R = L.row, cut = 0.34 * R.w;
    if (R.h && !D.format?.w) { if (s.style?.clock !== false) put('time', 'Length and speed', R.x, R.y, cut, R.h); if (s.style?.scale !== false) put('air', 'Change the colors', R.x + cut + 10, R.y, R.w - cut - 10, R.h); } if (!D.format?.w) put('style', 'Your name and the small print', L.foot.x, L.foot.y - 4, L.foot.w, L.foot.h + 8);
    L.panels.forEach((p) => { if (!p.head) return; const num = s.measure.what !== 'none', c = num ? 0.5 * p.w : p.w; if (s.sides.length > 1) put('compare', 'Rename or change the versions', p.x, p.y, c, p.head); else put('measure', 'What is measured', p.x, p.y, c, p.head); if (num) put('measure', 'What the number means', p.x + c, p.y, p.w - c, p.head); }); return out;
  }
  areaAt(X, Y) { return this.areas().find(a => X >= a.x && X <= a.x + a.w && Y >= a.y && Y <= a.y + a.h) || null; }

  // ---------- what can be grabbed ----------
  // the dots and arrows of what is selected: [{ kind, p: place in the room, at: place in the picture }]
  grips(i) {
    const s = this.D.sides[i], b = s?.b, out = [], put = (kind, p, lift = 0, more = {}) => { const q = this.px(i, p); out.push({ kind, p, at: [q[0], q[1] - lift], ...more }); }; if (!s?.eye || !this.sel) return out; const k = this.scale || 1, up = 30 / k;
    if (pinOf(this.sel) >= 0) { const q = this.pins(i).find(p => p.n === pinOf(this.sel)); return q ? [{ kind: q.kind === 'arrow' ? 'swing' : 'scale', p: null, at: q.grip, pin: q }] : out; }
    const q = this.thing(i); if (q) { const c = mid(q.box), r = this.reach(q), a = q.t.turn * Math.PI / 180, base = [q.m[3], q.m[7], q.m[11]]; put('turn', [base[0] + Math.sin(a) * r, base[1], base[2] + Math.cos(a) * r]); put('lift', [c[0], q.box.hi[1], c[2]], up); return out; }
    if (this.sel === '@point' && b.mark) { put('lift', b.mark, up); put('point', b.mark); put('point', [b.mark[0], b.roomBox.lo[1], b.mark[2]], 0, { foot: true }); }
    const j = openingOf(this.sel), h = b.holes[j]; if (h && !this.hidden(i, h.o.wall)) for (const c of this.corners(b, h)) put('size', c.p, 0, { c: c.c });
    return out;
  }
  reach(q) { return 0.5 * Math.max(q.box.hi[0] - q.box.lo[0], q.box.hi[2] - q.box.lo[2]) + 0.14 * Math.max(...this.D.fit[0].hi.map((v, a) => v - this.D.fit[0].lo[a])) / 5; }
  corners(b, h) { const a = h.a, [u, v] = a === 0 ? [2, 1] : a === 2 ? [0, 1] : [0, 2], at = (h.box.lo[a] + h.box.hi[a]) / 2; return [[0, 0], [1, 0], [1, 1], [0, 1]].map(c => { const p = [0, 0, 0]; p[a] = at; p[u] = c[0] ? h.box.hi[u] : h.box.lo[u]; p[v] = c[1] ? h.box.hi[v] : h.box.lo[v]; return { p, c }; }); }
  sheetGrip(i) { const s = this.D.sides[i], a = s.axis, r = s.region, p = [(r.lo[0] + r.hi[0]) / 2, r.hi[1], (r.lo[2] + r.hi[2]) / 2]; if (a === 1) { p[0] = r.lo[0]; p[2] = r.hi[2]; } p[a] = s.sliceAt; return p; }
  // what is under the mouse in side i: { sel, t, p } or null
  under(i, X, Y, k) {
    const s = this.D.sides[i], b = s.b, r = this.ray(i, X, Y), near = (p, d = NEAR) => { const q = this.px(i, p); return Math.hypot(q[0] - X, q[1] - Y) * k < d; }; if (b.mark && near(b.mark)) return { sel: '@point', p: b.mark }; const pin = this.pinAt(i, X, Y, k); if (pin) return pin;
    if (s.onSlice && this.D.scene.show.look === 'sheet' && near(this.sheetGrip(i))) return { sel: '@sheet', p: this.sheetGrip(i) };
    const best = this.first(i, r); if (best) return best;
    for (const q of b.set.placed) { const c = rayBox(r, q.box.lo.map(v => v - 0.02), q.box.hi.map(v => v + 0.02)); if (c && near(mid(q.box), 20)) return { sel: q.t.id, t: c.t0, p: mid(q.box) }; } return null; // thin things are easy to miss
  }
  // the first thing, window or door a ray meets
  first(i, r) {
    const b = this.D.sides[i].b; let best = null; for (const q of b.set.placed) { const c = rayBox(r, q.box.lo, q.box.hi); if (!c || (best && c.t0 > best.t)) continue; const t = q.mesh.idx.length > 1.5e6 ? c.t0 : rayMesh(r, q.mesh); if (t !== null && (!best || t < best.t)) best = { sel: q.t.id, t, p: add(r.o, r.d, t) }; }
    b.holes.forEach((h, j) => { if (this.hidden(i, h.o.wall)) return; const a = h.a, p = onPlane(r, a, (h.box.lo[a] + h.box.hi[a]) / 2); if (!p || [0, 1, 2].some(c => c !== a && (p[c] < h.box.lo[c] || p[c] > h.box.hi[c]))) return; const t = dot(sub(p, r.o), r.d); if (!best || t < best.t) best = { sel: '@open:' + j, t, p }; });
    return best;
  }

  // ---------- arrows, emoji, circles and name tags ----------
  // the ones in the picture of side i, with the shape they have there. seen: they are on screen at this moment of the video
  pins(i) {
    const s = this.D.sides[i], q = s?.eye; if (!q || !s.b.set || !this.D.scene?.stickers?.length) return []; const T = Math.max(0, this.D.k || 0) / (this.D.fps || 30), c = this.over.getContext('2d');
    return this.D.pins(s, i, q.cam, q.pw, q.ph).map(p => { const from = p.s.at || 0; return { ...stickerShape(c, q, p, font), n: p.n, s: p.s, seen: T >= from && T <= from + (p.s.for ?? 1e9) }; });
  }
  pinAt(i, X, Y, k) {
    for (const q of this.pins(i).reverse()) {
      if (!q.seen && pinOf(this.sel) !== q.n) continue; let hit; if (q.kind === 'ring') hit = Math.abs(Math.hypot((X - q.x) / q.rx, (Y - q.y) / q.ry) - 1) * Math.min(q.rx, q.ry) < 13 / k; // only its line, so that what is inside can still be grabbed
      else if (q.kind === 'arrow') { const u = [q.tail[0] - q.tip[0], q.tail[1] - q.tip[1]], t = clamp(((X - q.tip[0]) * u[0] + (Y - q.tip[1]) * u[1]) / (u[0] ** 2 + u[1] ** 2), 0, 1); hit = Math.hypot(X - q.tip[0] - t * u[0], Y - q.tip[1] - t * u[1]) < Math.max(13 / k, 0.7 * q.wide); } else hit = X > q.box[0] - 4 / k && X < q.box[2] + 4 / k && Y > q.box[1] - 4 / k && Y < q.box[3] + 4 / k;
      if (hit) return { sel: '@pin:' + q.n, p: null, pin: q };
    } return null;
  }
  // A place on the screen as something they can hold on to: a spot on the thing that is there (it goes
  // along when the thing moves), or a spot in the air. A circle near the middle of a thing goes around all of it.
  pinTo(i, X, Y, d, k) {
    const s = this.D.sides[i], q = s.eye, b = s.b, x = clamp(X, q.x + 2, q.x + q.w - 2), y = clamp(Y, q.y + 2, q.y + q.h - 2), r = this.ray(i, x, y), mm = (v) => v.map(t => +t.toFixed(3)), g = d.pin, ring = this.D.scene.stickers?.[pinOf(d.sel)]?.kind === 'ring', real = g ? Math.sqrt(g.rx * g.ry) : 0, fit = (base) => (ring && real ? { size: +clamp(real / base, 0.1, 6).toFixed(2) } : {}); // a circle keeps its size on the screen
    const u = this.first(i, r), seen = u && this.thing(i, u.sel); if (ring) { let best = null; for (const t of seen ? [seen] : b.set.placed) { if (!rayBox(r, t.box.lo, t.box.hi)) continue; const v = this.D.spanOf(t.box, q.cam, q.pw, q.ph), far = Math.hypot(q.x + v.x * q.w - x, q.y + v.y * q.h - y) * k; if ((d.sticky || far < clamp(0.17 * Math.min(v.w * q.w, v.h * q.h) * k, 6, 24)) && (!best || far < best.far)) best = { far, id: t.t.id }; } if (best) return { on: best.id, point: null, size: g && g.s.on === best.id && !g.s.point ? g.s.size ?? null : null }; }
    const t = seen; if (t) { const v = this.D.spanOf(t.box, q.cam, q.pw, q.ph), z = clamp(Math.min(q.w, q.h) / 520, 0.6, 1.5); return { on: u.sel, point: mm(pointIn(t.m, u.p)), ...fit(Math.sqrt(Math.max(v.w * q.w * 0.62, 34 * z) * Math.max(v.h * q.h * 0.62, 34 * z))) }; }
    const p = u ? u.p : this.midAir(i, r); return p && { on: mm(p.map((v, a) => v - b.off[a])), point: null, ...fit(34 * clamp(Math.min(q.w, q.h) / 520, 0.6, 1.5)) };
  }
  pinPatch(d, i, X, Y, k, free) {
    const q = d.pin; if (d.kind === 'swing') { const dx = X - q.x, dy = Y - q.y, step = free ? 1 : 5, a = Math.round((Math.atan2(dy, dx) * 180 / Math.PI + 90) / step) * step; return { angle: ((a + 540) % 360) - 180, size: +clamp((Math.hypot(dx, dy) - q.gap - 14 * q.k) / (118 * q.k), 0.3, 6).toFixed(2) }; } // the end of the arrow comes along with the mouse
    if (d.kind === 'scale') { const o = q.kind === 'ring' ? [q.x, q.y] : q.hold, far = (x, y) => Math.hypot(x - o[0], y - o[1]); return { size: +clamp((q.s.size || 1) * far(X, Y) / Math.max(far(d.X, d.Y), 1), q.kind === 'ring' ? 0.1 : 0.3, 6).toFixed(2) }; }
    return d.sticky || !q ? this.pinTo(i, X, Y, d, k) : this.pinTo(i, q.hold[0] + X - d.X, q.hold[1] + Y - d.Y, d, k);
  }
  // the arrow keys: a few pixels to the side, on the same thing and as far away as it was. q: the sticker as it is in the clip now
  push(q, n, dx, dy) {
    const all = [this.side, ...this.D.sides.keys()], i = all.find(j => this.pins(j).some(p => p.n === n)); if (i === undefined) return null; const s = this.D.sides[i], k = this.scale || 1, t = Array.isArray(q.on) ? null : this.thing(i, q.on), at = t ? (q.point ? pointOf(t.m, q.point) : mid(t.box)) : Array.isArray(q.on) ? q.on.map((v, a) => v + s.b.off[a]) : s.b.mark; if (!at) return null;
    const c = s.eye.cam.dir, e = this.px(i, at), r = this.ray(i, e[0] + dx / k, e[1] + dy / k), p = add(r.o, r.d, dot(sub(at, r.o), c) / dot(r.d, c)); return t ? { on: q.on, point: pointIn(t.m, p).map(v => +v.toFixed(3)) } : { on: p.map((v, a) => +(v - s.b.off[a]).toFixed(3)), point: null };
  }

  // ---------- pressing, moving, letting go ----------
  down(e) {
    const [X, Y, k] = this.at(e), i = this.sideAt(X, Y); this.scale = k; if (i < 0) { const a = e.button === 0 && this.areaAt(X, Y); if (a) { this.spot = null; this.on.area?.(a.page); } return; } const g = this.sel ? this.grips(i).find(q => Math.hypot(q.at[0] - X, q.at[1] - Y) * k < NEAR) : null;
    if (g) { this.side = i; this.start(g.kind, this.sel, i, this.ray(i, X, Y), g.p, { ...g, X, Y }); return; }
    const u = e.button === 0 ? this.under(i, X, Y, k) : null; if (u) { this.side = i; this.sel = u.sel === '@sheet' ? this.sel : u.sel; if (u.sel !== '@sheet') this.on.select(u.sel, i); this.start(u.pin ? 'pin' : u.sel === '@sheet' ? 'sheet' : u.sel === '@point' ? 'point' : openingOf(u.sel) >= 0 ? 'open' : 'move', u.sel, i, this.ray(i, X, Y), u.p, { X, Y, pin: u.pin }); return; }
    if (this.sel) { this.sel = null; this.on.select(null, i); } this.drag = { kind: 'orbit', x: e.clientX, y: e.clientY }; this.view.style.cursor = 'grabbing';
  }
  start(kind, sel, i, r, p, more = {}) {
    const b = this.D.sides[i].b, q = this.thing(i, sel), o = b.holes[openingOf(sel)]?.o; this.drag = { kind, sel, i, p, r0: r, moved: false, patch: null, box: { off: b.off, size: b.side.place.type === 'room' ? b.side.place.size : null }, ...more };
    if (q) Object.assign(this.drag, { at0: [...q.t.at], y0: q.m[7] - b.off[1], base: [q.m[3], q.m[7], q.m[11]], turn0: q.t.turn }); else if (o) Object.assign(this.drag, { o: { ...o }, mid: mid(b.holes[openingOf(sel)].box) }); else if (sel === '@point') this.drag.at0 = b.mark.map((v, a) => v - b.off[a]);
    if (kind === 'lift') this.drag.s0 = onLine(r, p, [0, 1, 0]); if (kind === 'sheet') { const ax = this.D.sides[i].axis, n = [0, 0, 0]; n[ax] = 1; this.drag.n = n; this.drag.ax = ax; this.drag.s0 = onLine(r, p, n); }
  }
  // Something hangs on the mouse until the next click.
  carry(sel) { this.drag = { kind: pinOf(sel) >= 0 ? 'pin' : openingOf(sel) >= 0 ? 'open' : sel === '@point' ? 'point' : 'move', sel, sticky: true, fresh: true }; this.sel = sel; this.view.style.cursor = 'crosshair'; }
  letGo() { this.drag = null; this.view.style.cursor = ''; }
  finish() { const d = this.drag; this.letGo(); if (d.kind === 'orbit') this.on.orbit(0, 0, true); else if (d.patch) this.on.change(d.sel, d.patch, d.i, true, d.free); else if (d.sticky) this.on.change(d.sel, {}, 0, true); this.draw(); }
  moved(e) {
    const [X, Y, k] = this.at(e); this.scale = k; const d = this.drag; if (!d) { this.hover(X, Y, k); return; } if (d.kind === 'orbit') { this.on.orbit(e.clientX - d.x, e.clientY - d.y, false); return; }
    if (d.kind === 'pin' || d.kind === 'swing' || d.kind === 'scale') { if (d.sticky) { const j = this.sideAt(X, Y); if (j < 0) return; d.i = this.side = j; } else if (!d.moved && Math.hypot(X - d.X, Y - d.Y) * k < 4) return; const patch = this.pinPatch(d, d.i, X, Y, k, e.altKey); if (!patch) return; Object.assign(d, { moved: true, patch, free: e.altKey }); this.on.change(d.sel, patch, d.i, false, e.altKey); return; }
    let i = d.i; if (d.sticky) { i = this.sideAt(X, Y); if (i < 0) return; if (d.i !== i || d.fresh) { const b = this.D.sides[i].b; if (d.kind === 'move' ? !this.thing(i, d.sel) : d.kind === 'open' ? !b.holes[openingOf(d.sel)] : !b.mark) return; this.start(d.kind, d.sel, i, this.ray(i, X, Y), null); Object.assign(this.drag, { sticky: true }); } }
    const r = this.ray(i, X, Y), patch = this.patchFor(this.drag, r, e.altKey, e.shiftKey); if (!patch) return; if (!this.drag.sticky && !this.drag.moved && Math.hypot(X - this.drag.X, Y - this.drag.Y) * k < 4) return; this.drag.moved = true; this.drag.patch = patch; this.drag.free = e.altKey; this.on.change(this.drag.sel, patch, i, false, e.altKey);
  }
  patchFor(d, r, free, tall) {
    const snap = (v) => (free ? +v.toFixed(3) : +(Math.round(v / 0.05) * 0.05).toFixed(3)), S = d.box.size, off = d.box.off, i = d.i, s = this.D.sides[i], dir = s.eye.cam.dir, level = Math.abs(dir[1]) < 0.12, inRoom = (v, a) => (S ? clamp(v, 0, S[a]) : v);
    // seen level from the side, the floor is only a line: then up is up and sideways is sideways
    const wallward = () => { const a = Math.abs(dir[0]) > Math.abs(dir[2]) ? 0 : 2, q = onPlane(r, a, d.p ? d.p[a] : d.base ? d.base[a] : (s.b.roomBox.lo[a] + s.b.roomBox.hi[a]) / 2); return q && { q, a }; };
    if (d.kind === 'turn') { const q = onPlane(r, 1, d.base[1]); if (!q) return null; const a = Math.atan2(q[0] - d.base[0], q[2] - d.base[2]) * 180 / Math.PI; return { turn: ((free ? Math.round(a) : Math.round(a / 15) * 15) % 360 + 360) % 360 }; }
    if (d.kind === 'lift' || (tall && (d.kind === 'move' || d.kind === 'point') && d.p)) { if (d.kind !== 'lift' && d.s0 === undefined) d.s0 = onLine(d.r0, d.p, [0, 1, 0]); const dy = onLine(r, d.p, [0, 1, 0]) - d.s0; if (d.sel === '@point') return { at: [d.at0[0], inRoom(Math.max(0, snap(d.at0[1] + dy)), 1), d.at0[2]] }; return { y: Math.max(0, snap(d.y0 + dy)) }; }
    if (d.kind === 'sheet') return { sheet: +clamp(snap(d.p[d.ax] + onLine(r, d.p, d.n) - d.s0 - off[d.ax]), 0, S ? S[d.ax] : 1e6).toFixed(3) };
    if (d.kind === 'move') {
      if (level) { const w = wallward(); if (!w) return null; const c = 2 - w.a, g = d.p || [d.base[0], d.base[1], d.base[2]], at = [...d.at0]; at[c === 0 ? 0 : 1] = inRoom(snap(d.at0[c === 0 ? 0 : 1] + w.q[c] - g[c]), c); const dy = w.q[1] - g[1]; return Math.abs(dy) < 0.12 ? { at } : { at, y: Math.max(0, snap(d.y0 + dy)) }; }
      const g = d.p || d.base, q = onPlane(r, 1, g[1]); if (!q) return null; return { at: [inRoom(snap(d.at0[0] + q[0] - g[0]), 0), inRoom(snap(d.at0[1] + q[2] - g[2]), 2)] };
    }
    if (d.kind === 'point') {
      if (s.onSlice && (d.sticky || level)) { const q = onPlane(r, s.axis, s.sliceAt); return q && { at: q.map((v, a) => inRoom(snap(v - off[a]), a)) }; } // on the sheet
      if (d.sticky) { const q = this.midAir(i, r); return q && { at: q.map((v, a) => (a === 1 ? Math.max(0.05, inRoom(snap(v - off[a]), a)) : inRoom(snap(v - off[a]), a))) }; }
      if (level) { const w = wallward(); return w && { at: w.q.map((v, a) => (a === w.a ? d.at0[a] : inRoom(snap(v - off[a]), a))) }; } const g = d.p, q = onPlane(r, 1, g[1]); return q && { at: [inRoom(snap(d.at0[0] + q[0] - g[0]), 0), d.at0[1], inRoom(snap(d.at0[2] + q[2] - g[2]), 2)] };
    }
    if (d.kind === 'open') {
      const R = s.b.roomBox, c = rayBox(r, R.lo, R.hi), o = d.o, room = (q) => q.map((v, a) => v - off[a]); let wall = o.wall, q = null; if (wall === 'ceiling') q = onPlane(r, 1, R.hi[1]); else if (c) { const p = add(r.o, r.d, c.t1), side = r.d[c.face] > 0 ? 1 : 0, name = Object.keys(WALLS).find(w => WALLS[w][0] === c.face && WALLS[w][1] === side); if (name && name !== 'ceiling' && !this.hidden(i, name)) { wall = name; q = p; } }
      if (!q) { const [a, e] = WALLS[wall]; q = onPlane(r, a, e ? R.hi[a] : R.lo[a]); } if (!q) return null; if (d.p && wall === o.wall) q = q.map((v, a) => v - d.p[a] + d.mid[a]); return onWall(o, wall, room(q), S, snap);
    }
    if (d.kind === 'size') { const o = d.o, h = s.b.holes[openingOf(d.sel)], [a] = WALLS[o.wall], [u, v] = a === 0 ? [2, 1] : a === 2 ? [0, 1] : [0, 2], q = onPlane(r, a, d.p[a]); if (!q) return null; const far = this.corners(s.b, { ...h, box: d.was ||= { lo: [...h.box.lo], hi: [...h.box.hi] } }).find(z => z.c[0] !== d.c[0] && z.c[1] !== d.c[1]).p, A = inRoom(snap(q[u] - off[u]), u), B = inRoom(snap(q[v] - off[v]), v), A0 = far[u] - off[u], B0 = far[v] - off[v], w = Math.max(0.1, Math.abs(A - A0)), t = Math.max(0.1, Math.abs(B - B0)); return { w: +w.toFixed(3), h: +t.toFixed(3), at: +(A0 + Math.sign(A - A0 || 1) * w / 2).toFixed(3), y: +(o.wall === 'ceiling' ? B0 + Math.sign(B - B0 || 1) * t / 2 : Math.max(0, Math.min(B0, B0 + Math.sign(B - B0 || 1) * t))).toFixed(3) }; }
    return null;
  }
  // A click into empty air has no depth of its own. Take it from the thing the mouse is nearest to
  // (a point above someone's head is meant over them), else from the middle of the room.
  midAir(i, r) {
    const s = this.D.sides[i], b = s.b, f = s.eye.cam.dir, flat = Math.hypot(f[0], f[2]), n = flat > 0.2 ? [f[0] / flat, 0, f[2] / flat] : [0, 1, 0], R = b.roomBox, room = this.D.fit[i]; let c = mid(room), best = 0.6 * Math.max(0.3, (room.hi[1] - room.lo[1]) / 2.6);
    for (const q of b.set.placed) { const m = mid(q.box), t = dot(sub(m, r.o), n) / dot(r.d, n), p = add(r.o, r.d, t), d = Math.hypot(...p.map((v, a) => Math.max(q.box.lo[a] - v, 0, v - q.box.hi[a]))); if (d < best) { best = d; c = m; } }
    const t = dot(sub(c, r.o), n) / dot(r.d, n); if (!(t > 0)) return null; const p = add(r.o, r.d, t), h = rayBox(r, R.lo, R.hi); return h && (p[1] < R.lo[1] || p.some((v, a) => v > R.hi[a] || v < R.lo[a])) ? add(r.o, r.d, clamp(t, h.t0, h.t1)) : p;
  }
  hover(X, Y, k) {
    const i = this.sideAt(X, Y), g = i >= 0 && this.sel ? this.grips(i).find(q => Math.hypot(q.at[0] - X, q.at[1] - Y) * k < NEAR) : null, u = i < 0 || g ? null : this.under(i, X, Y, k), was = this.hot?.sel, area = i < 0 ? this.areaAt(X, Y) : null, old = this.spot; this.spot = area; this.hot = u ? { sel: u.sel, i } : null;
    this.view.style.cursor = g ? { turn: 'grab', swing: 'grab', lift: 'ns-resize', size: 'nwse-resize', scale: 'nwse-resize', point: 'move' }[g.kind] : u ? 'move' : area ? 'pointer' : i >= 0 && this.D.scene.show.look !== 'flat' ? 'grab' : 'default'; if (was !== this.hot?.sel || old?.tag !== area?.tag || old?.y !== area?.y) this.draw();
  }

  // ---------- drawing the handles, on a canvas of their own so they never end up in a video ----------
  draw() {
    const { over, view } = this, dpr = window.devicePixelRatio || 1, r = view.getBoundingClientRect(), o = over.parentElement.getBoundingClientRect(), c = over.getContext('2d'); if (!r.width || !this.D || this.off) { c.clearRect(0, 0, over.width, over.height); return; }
    over.style.left = `${r.left - o.left}px`; over.style.top = `${r.top - o.top}px`; over.style.width = `${r.width}px`; over.style.height = `${r.height}px`; const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr); if (over.width !== W) over.width = W; if (over.height !== H) over.height = H; const L = this.D.L; if (!L) return; const k = this.scale = r.width / L.W; c.setTransform(dpr * k, 0, 0, dpr * k, 0, 0); c.clearRect(0, 0, L.W, L.H);
    if (this.spot) { const a = this.spot, r = 10 / k; c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 1.6 / k; c.setLineDash([6 / k, 4 / k]); c.beginPath(); c.roundRect(a.x - 4 / k, a.y - 2 / k, a.w + 8 / k, a.h + 4 / k, r); c.stroke(); c.setLineDash([]); this.label(c, a.x + a.w / 2, a.y < 40 / k ? a.y + a.h + 30 / k : a.y - 4 / k, a.tag, k); }
    this.D.sides.forEach((s, i) => {
      const q = s.eye; if (!q || !s.b.set) return; c.save(); c.beginPath(); c.rect(q.x, q.y, q.w, q.h); c.clip(); const line = (pts, color, w = 1.6, dash = []) => { c.strokeStyle = color; c.lineWidth = w / k; c.setLineDash(dash.map(v => v / k)); c.beginPath(); pts.forEach((p, j) => { const v = this.px(i, p); if (j) c.lineTo(v[0], v[1]); else c.moveTo(v[0], v[1]); }); c.stroke(); c.setLineDash([]); };
      if (s.onSlice && this.D.scene.show.look === 'sheet') { const g = this.px(i, this.sheetGrip(i)); c.fillStyle = '#ff7a5a'; c.strokeStyle = '#1a0f0b'; c.lineWidth = 1.5 / k; c.beginPath(); c.arc(g[0], g[1], 6.5 / k, 0, 7); c.fill(); c.stroke(); }
      for (const [sel, color, w] of [[this.hot && this.hot.sel !== this.sel ? this.hot.sel : null, 'rgba(255,255,255,0.75)', 1.2], [this.sel, YELLOW, 1.8]]) {
        if (!sel) continue; if (pinOf(sel) >= 0) { const g = this.pins(i).find(p => p.n === pinOf(sel)); if (g) this.around(c, g, color, w, k, sel !== this.sel); continue; } const t = this.thing(i, sel), h = s.b.holes[openingOf(sel)]; if (t) { const { lo, hi } = t.box, C = (a, b, d) => [a ? hi[0] : lo[0], b ? hi[1] : lo[1], d ? hi[2] : lo[2]]; for (const y of [0, 1]) line([C(0, y, 0), C(1, y, 0), C(1, y, 1), C(0, y, 1), C(0, y, 0)], color, w); for (const [a, d] of [[0, 0], [1, 0], [1, 1], [0, 1]]) line([C(a, 0, d), C(a, 1, d)], color, w); if (sel !== this.sel) this.tag(c, i, [(lo[0] + hi[0]) / 2, hi[1], (lo[2] + hi[2]) / 2], t.t.label || t.T.label, k); }
        else if (h && !this.hidden(i, h.o.wall)) { const g = this.corners(s.b, h).map(z => z.p); line([...g, g[0]], color, w + 0.6); if (sel !== this.sel) this.tag(c, i, g[2], h.o.kind, k); } else if (sel === '@point' && s.b.mark && sel !== this.sel) this.tag(c, i, s.b.mark, 'measuring point', k);
      }
      if (this.sel === '@point' && s.b.mark) { const m = s.b.mark, y0 = s.b.roomBox.lo[1], foot = [m[0], y0, m[2]], e = 0.035 * Math.max(...this.D.fit[i].hi.map((v, a) => v - this.D.fit[i].lo[a])); line([m, foot], YELLOW, 1.6, [5, 4]); line([[m[0] - e, y0, m[2]], [m[0] + e, y0, m[2]]], YELLOW, 2); line([[m[0], y0, m[2] - e], [m[0], y0, m[2] + e]], YELLOW, 2); }
      { const t = this.thing(i), b = t && blows(t.t); if (b) { const m = t.m, p = b.push, d = [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[4] * p[0] + m[5] * p[1] + m[6] * p[2], m[8] * p[0] + m[9] * p[1] + m[10] * p[2]], l = Math.hypot(...d) || 1, e = d.map(v => v / l), o = mid(t.box), from = b.high ? [m[3], m[7] + b.high * t.t.size, m[11]] : o, deep = 0.5 * Math.max(...e.map((v, a) => Math.abs(v) * (t.box.hi[a] - t.box.lo[a]))), long = deep + 0.4 + 0.32 * b.speed, A = this.px(i, add(from, e, deep * 0.7)), B = this.px(i, add(from, e, long)), a = Math.atan2(B[1] - A[1], B[0] - A[0]), w = 11 / k; if (Math.hypot(B[0] - A[0], B[1] - A[1]) * k > 12) for (const [lw, col] of [[7, 'rgba(6,12,22,0.65)'], [3.6, '#9fd8ff']]) { c.strokeStyle = c.fillStyle = col; c.lineWidth = lw / k; c.lineCap = 'round'; c.beginPath(); c.moveTo(A[0], A[1]); c.lineTo(B[0] - Math.cos(a) * w, B[1] - Math.sin(a) * w); c.stroke(); c.beginPath(); c.moveTo(B[0] + Math.cos(a) * w * 0.5, B[1] + Math.sin(a) * w * 0.5); c.lineTo(B[0] - Math.cos(a - 0.5) * w * 1.2, B[1] - Math.sin(a - 0.5) * w * 1.2); c.lineTo(B[0] - Math.cos(a + 0.5) * w * 1.2, B[1] - Math.sin(a + 0.5) * w * 1.2); c.closePath(); if (lw > 5) c.stroke(); c.fill(); } } }
      if (i === this.side || this.D.sides.length === 1) { const t = this.thing(i); if (t) { const R = this.reach(t), b = [t.m[3], t.m[7], t.m[11]]; line(Array.from({ length: 41 }, (_, j) => [b[0] + R * Math.sin(j * Math.PI / 20), b[1], b[2] + R * Math.cos(j * Math.PI / 20)]), 'rgba(255,207,63,0.5)', 1.2); }
        for (const g of this.grips(i)) { if (g.foot) continue; const [x, y] = g.at; c.fillStyle = YELLOW; c.strokeStyle = '#241c05'; c.lineWidth = 1.5 / k; c.beginPath(); if (g.kind === 'lift') { const u = 12 / k; c.moveTo(x, y - u); c.lineTo(x + u * 0.85, y); c.lineTo(x + u * 0.32, y); c.lineTo(x + u * 0.32, y + u * 1.5); c.lineTo(x - u * 0.32, y + u * 1.5); c.lineTo(x - u * 0.32, y); c.lineTo(x - u * 0.85, y); c.closePath(); } else c.arc(x, y, (g.kind === 'size' ? 6 : g.kind === 'scale' ? 7.5 : 9) / k, 0, 7); if (g.kind !== 'point') { c.fill(); c.stroke(); } if (g.kind === 'scale') { const r = 3.4 / k; c.lineWidth = 1.7 / k; c.beginPath(); for (const e of [1, -1]) { c.moveTo(x + e * r, y + e * r * 0.05); c.lineTo(x + e * r, y + e * r); c.lineTo(x + e * r * 0.05, y + e * r); } c.moveTo(x - r, y - r); c.lineTo(x + r, y + r); c.stroke(); } if (g.kind === 'turn' || g.kind === 'swing') { const r = 4.6 / k; c.beginPath(); c.arc(x, y, r, -2.4, 1.6); c.lineWidth = 1.8 / k; c.stroke(); const q = 1.6; c.beginPath(); c.moveTo(x + r * Math.cos(q) - 3.6 / k, y + r * Math.sin(q)); c.lineTo(x + r * Math.cos(q) + 1.2 / k, y + r * Math.sin(q) - 3 / k); c.lineTo(x + r * Math.cos(q) + 1.2 / k, y + r * Math.sin(q) + 3 / k); c.closePath(); c.fillStyle = '#241c05'; c.fill(); } } }
      c.restore();
    });
  }
  // a line around an arrow, an emoji, a circle or a name tag
  around(c, q, color, w, k, named) {
    const m = 5 / k; c.save(); c.strokeStyle = color; c.lineWidth = w / k; c.beginPath(); let top; if (q.kind === 'ring') { c.ellipse(q.x, q.y, q.rx + 2 * m, q.ry + 2 * m, -0.08, 0, 7); top = [q.x, q.y - q.ry - 2 * m]; }
    else if (q.kind === 'arrow') { const L = Math.hypot(q.tail[0] - q.tip[0], q.tail[1] - q.tip[1]), v = q.wide + m; top = [(q.tip[0] + q.tail[0]) / 2, Math.min(q.tip[1], q.tail[1]) - m]; c.translate(q.tip[0], q.tip[1]); c.rotate(Math.atan2(q.tail[1] - q.tip[1], q.tail[0] - q.tip[0])); c.roundRect(-1.6 * m, -v, L + 4 * m, 2 * v, 2 * m); }
    else { c.roundRect(q.box[0] - m, q.box[1] - m, q.box[2] - q.box[0] + 2 * m, q.box[3] - q.box[1] + 2 * m, 2 * m); top = [(q.box[0] + q.box[2]) / 2, q.box[1] - m]; } c.stroke(); c.restore(); if (named) this.label(c, top[0], top[1], STICKERS[q.kind], k);
  }
  tag(c, i, p, text, k) { const [x, y] = this.px(i, p); this.label(c, x, y, text, k); }
  label(c, x, y, text, k) { c.font = `600 ${13 / k}px system-ui, sans-serif`; const w = c.measureText(text).width + 16 / k, h = 23 / k, L = this.D.L; x = clamp(x, w / 2 + 2, L.W - w / 2 - 2); c.fillStyle = 'rgba(12,15,20,0.9)'; c.beginPath(); c.roundRect(x - w / 2, y - h - 8 / k, w, h, 7 / k); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, x, y - h / 2 - 8 / k); }
}
