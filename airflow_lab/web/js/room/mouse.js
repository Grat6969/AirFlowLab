// The mouse in the 3D picture of My room: drag anything where it should go, pull the yellow dot to
// turn it, pull the arrow to lift it. Dragging the background turns the camera (render.js does that).
// Also draws, on a canvas of its own: the outline of what is picked, and the places where the air
// is measured with what it does there.

import { bodyGeometry, wallPoint, wallYaw, dirFrom } from '../scenario.js';
import { thingName } from './words.js';

const YELLOW = '#ffcf3f', NEAR = 16, WALL_OF = [['left', 'right'], null, ['back', 'front']];
const clamp = (v, a, b) => Math.min(Math.max(a, b), Math.max(a, v)), r2 = (v) => Math.round(v * 100) / 100;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], along = (r, t) => r.o.map((v, a) => v + t * r.d[a]);
// where the ray meets the level (or upright) plane through `at` across axis a
const onPlane = (r, a, at) => { const t = (at - r.o[a]) / r.d[a]; return Number.isFinite(t) && t > 0 ? along(r, t) : null; };
// how far up the upright line through p the ray passes closest
const upLine = (r, p) => { const w = p.map((v, a) => v - r.o[a]), b = r.d[1], q = 1 - b * b; return Math.abs(q) < 1e-6 ? 0 : (b * dot(r.d, w) - w[1]) / q; };

// ---------- where things are: boxes, each { c: middle, h: half sizes, yaw } ----------
export function partsOf(o, scen, isYou = false) {
  const R = scen.room, box = (c, h, yaw = 0) => ({ c, h, yaw }), wall = (y, h, deep) => box(wallPoint(R, o.wall, o.along, y, deep), [(o.width ?? o.size ?? 0.5) / 2, h, deep], wallYaw(o.wall));
  if (isYou || o.type === 'person') {  // around every limb
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const k of bodyGeometry(scen, o).caps) for (const p of [k.a, k.b]) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a] - k.r); hi[a] = Math.max(hi[a], p[a] + k.r); }
    return [box(lo.map((v, a) => (v + hi[a]) / 2), lo.map((v, a) => (hi[a] - v) / 2))];
  }
  switch (o.type) {
    case 'box': case 'heat_source': return [box([o.x, o.y + o.height / 2, o.z], [o.width / 2, o.height / 2, o.depth / 2], o.yaw)];
    case 'box_fan': return [box([o.x, o.y, o.z], [o.size / 2, o.size / 2, 0.07], o.yaw)];
    case 'desk_fan': return [box([o.x, o.y, o.z], [o.size / 2, o.size / 2, 0.09], o.yaw)];
    case 'pedestal_fan': return [box([o.x, o.y, o.z], [o.size / 2, o.size / 2, 0.09], o.yaw), box([o.x, (o.y - o.size / 2) / 2, o.z], [0.04, Math.max(0.02, (o.y - o.size / 2) / 2), 0.04], o.yaw)];
    case 'tower_fan': return [box([o.x, (o.y + o.height / 2) / 2, o.z], [0.1, (o.y + o.height / 2) / 2, 0.1], o.yaw)];
    case 'ceiling_fan': return [box([o.x, R.height - o.drop, o.z], [o.diameter / 2, 0.07, o.diameter / 2]), box([o.x, R.height - o.drop / 2, o.z], [0.05, o.drop / 2, 0.05])];
    case 'portable_ac': return [box([o.x, 0.38, o.z], [0.22, 0.38, 0.18], o.yaw)];
    case 'ceiling_vent': return [box([o.x, R.height, o.z], [o.size / 2, 0.03, o.size / 2])];
    case 'floor_vent': return [box([o.x, 0.01, o.z], [o.width / 2, 0.03, o.length / 2])];
    case 'window_ac': return [wall(o.y, 0.19, 0.14)];
    case 'minisplit': return [wall(o.y, 0.14, 0.11)];
    case 'window': return [wall(o.y + o.height / 2, o.height / 2, 0.03)];
    case 'window_fan': return [wall(o.y, o.size / 2, 0.05)];
    case 'door': return [wall(o.height / 2, o.height / 2, 0.03)];
    default: return [];
  }
}
// Something that stands in the room stops at the walls instead of going halfway through them, unless it is longer than
// the room anyway. Changes its x and z when it has to.
export function keepIn(o, scen, isYou = false) {
  if (o.wall || o.type === 'spot') return; const parts = partsOf(o, scen, isYou); if (!parts.length) return;
  for (const [k, a, L] of [['x', 0, scen.room.width], ['z', 2, scen.room.depth]]) { let lo = 1e9, hi = -1e9; for (const b of parts) { const t = b.yaw * Math.PI / 180, c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t)), half = a === 0 ? c * b.h[0] + s * b.h[2] : s * b.h[0] + c * b.h[2]; lo = Math.min(lo, b.c[a] - half); hi = Math.max(hi, b.c[a] + half); } const min = o[k] - lo, max = L - (hi - o[k]); if (min <= max && (o[k] < min || o[k] > max)) o[k] = r2(clamp(o[k], min, max)); }
}
// how far along the ray a turned box begins, or null
function hitBox(r, b) {
  const a = b.yaw * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), w = r.o.map((v, q) => v - b.c[q]), o = [w[0] * c - w[2] * s, w[1], w[0] * s + w[2] * c], d = [r.d[0] * c - r.d[2] * s, r.d[1], r.d[0] * s + r.d[2] * c]; let t0 = 0, t1 = 1e9;
  for (let q = 0; q < 3; q++) { if (Math.abs(d[q]) < 1e-9) { if (Math.abs(o[q]) > b.h[q]) return null; continue; } let n = (-b.h[q] - o[q]) / d[q], f = (b.h[q] - o[q]) / d[q]; if (n > f) [n, f] = [f, n]; t0 = Math.max(t0, n); t1 = Math.min(t1, f); } return t0 <= t1 ? t0 : null;
}
const corners = (b) => { const a = b.yaw * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), at = (x, y, z) => [b.c[0] + x * b.h[0] * c + z * b.h[2] * s, b.c[1] + y * b.h[1], b.c[2] - x * b.h[0] * s + z * b.h[2] * c]; return [-1, 1].map(y => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => at(x, y, z))); };

export class RoomMouse {
  // app: the page (main.js). view: the 3D picture, over: a canvas on top of it for the outlines
  constructor(app, view, over) {
    this.app = app; this.view = view; this.over = over; this.hot = null; this.drag = null; this.seen = ''; const cv = view.canvas;
    let next = null; const later = (e) => { const first = !next; next = e; if (first) requestAnimationFrame(() => { const q = next; next = null; if (q) this.moved(q); }); };
    const stop = (e) => { e.stopImmediatePropagation(); e.preventDefault(); };
    cv.addEventListener('pointerdown', (e) => { if (this.drag?.sticky) { next = null; this.moved(e); this.finish(); stop(e); return; } if (e.button !== 0 || e.shiftKey && !this.under(...this.at(e))) return; if (this.down(e)) { cv.setPointerCapture(e.pointerId); stop(e); } else this.press = [e.clientX, e.clientY]; }, true);
    cv.addEventListener('pointermove', (e) => { if (this.drag) { e.stopImmediatePropagation(); later(e); } else if (!e.buttons) later(e); }, true);
    cv.addEventListener('pointerup', (e) => { if (this.drag && !this.drag.sticky) { next = null; this.moved(e); this.finish(); e.stopImmediatePropagation(); return; } if (this.press && Math.hypot(e.clientX - this.press[0], e.clientY - this.press[1]) < 4 && this.app.S.sel) this.app.select(null); this.press = null; }, true);
    cv.addEventListener('pointercancel', () => { if (this.drag && !this.drag.sticky) this.cancel(); }, true);
    cv.addEventListener('pointerleave', () => { if (!this.drag && this.hot) { this.hot = null; this.draw(); } });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.drag) { e.stopImmediatePropagation(); this.cancel(); } }, true);
    addEventListener('pointerdown', (e) => { if (this.drag?.sticky && e.target !== cv) this.finish(); }, true); // clicked elsewhere: it stays where it is
  }
  at(e) { const r = this.view.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  get scen() { return this.app.S.scen; }
  find(id) { return id === '__you' ? this.scen.person : this.scen.objects.find(o => o.id === id) || null; }
  parts(id) { const o = this.find(id); return o ? partsOf(o, this.scen, id === '__you') : []; }
  get busy() { const S = this.app.S; return !!S.measure || !!S.spot?.running; } // a test is running: look, don't touch

  // ---------- what is under the mouse ----------
  // spots: [{ id, o, p: place on the screen }]
  spots() { return this.scen.objects.filter(o => o.type === 'spot').map(o => ({ id: o.id, o, p: this.view.project([o.x, o.y, o.z]) })).filter(q => q.p); }
  first(r) { let best = null; for (const id of ['__you', ...this.scen.objects.map(o => o.id)]) for (const b of this.parts(id)) { const t = hitBox(r, b); if (t !== null && (!best || t < best.t)) best = { id, t }; } return best && { ...best, p: along(r, best.t) }; }
  under(x, y) { const s = this.spots().filter(q => Math.hypot(q.p[0] - x, q.p[1] - y) < NEAR).pop(); return s ? { id: s.id, p: [s.o.x, s.o.y, s.o.z] } : this.first(this.view.ray(x, y)); }
  // the dot that turns and the arrow that lifts what is picked
  grips() {
    const id = this.app.S.sel, o = this.find(id), out = []; if (!o || this.busy) return out; const put = (kind, p, lift = 0) => { const q = this.view.project(p); if (q) out.push({ kind, p, at: [q[0], q[1] - lift] }); };
    if (o.type === 'spot') { put('lift', [o.x, o.y, o.z], 34); return out; } const P = this.parts(id); if (!P.length) return out; const top = Math.max(...P.map(b => b.c[1] + b.h[1])), T = this.app.S.cat.types[o.type];
    if (o.yaw != null && !T?.fields?.includes('wall')) { const long = o.posture === 'lying' ? o.height / 2 : Math.max(...P.map(b => Math.max(b.h[0], b.h[2]))), d = dirFrom(o.yaw); put('turn', [o.x + d[0] * (long + 0.3), P[0].c[1], o.z + d[2] * (long + 0.3)]); }
    if (o.y != null || o.drop != null) put('lift', [P[0].c[0], top, P[0].c[2]], 30); return out;
  }

  // ---------- pressing, moving, letting go ----------
  down(e) {
    if (this.busy) return false; const [x, y] = this.at(e), g = this.grips().find(q => Math.hypot(q.at[0] - x, q.at[1] - y) < NEAR), r = this.view.ray(x, y);
    if (g) { this.start(g.kind, this.app.S.sel, r, g.p, x, y); return true; } const u = this.under(x, y); if (!u) return false;
    if (this.app.S.sel !== u.id) this.app.select(u.id); this.start('move', u.id, r, u.p, x, y); return true;
  }
  start(kind, id, r, p, x, y) { const o = this.find(id), was = JSON.parse(JSON.stringify(o)); this.drag = { kind, id, p, x, y, was, mid: this.parts(id)[0]?.c || [o.x, o.y, o.z], up0: upLine(r, p), moved: false }; }
  // It hangs on the mouse until the next click. fresh: it was just added, so Esc takes it away again
  carry(id, fresh = false) { const o = this.find(id); if (!o) return; this.drag = { kind: 'move', id, p: null, was: JSON.parse(JSON.stringify(o)), sticky: true, fresh, moved: false }; this.view.canvas.style.cursor = 'crosshair'; this.app.hint(`Move into the picture and click where it goes.${fresh ? ' Esc: never mind.' : ''}`); }
  letGo() { this.drag = null; this.view.canvas.style.cursor = ''; this.app.hint(''); }
  cancel() { const d = this.drag, o = this.find(d.id); this.letGo(); if (d.fresh) { this.app.undo(); return; } if (o) Object.assign(o, d.was); this.view.putBack(); this.app.S.plan.draw(); this.app.select(d.id); this.draw(); }
  finish() { const d = this.drag; this.letGo(); if (d.moved) this.app.changed('mouse'); else this.app.select(d.id); this.draw(); }
  moved(e) {
    const [x, y] = this.at(e), d = this.drag; if (!d) { this.hover(x, y); return; } if (!d.sticky && !d.moved && Math.hypot(x - d.x, y - d.y) < 4) return;
    const o = this.find(d.id); if (!o) { this.letGo(); return; } const patch = this.patchFor(d, o, this.view.ray(x, y), x, y, e.altKey, e.shiftKey); if (!patch) return; d.moved = true; Object.assign(o, patch); const S = this.app.S; if (d.kind === 'turn') { o.x = d.was.x; o.z = d.was.z; } if (!e.altKey) keepIn(o, this.scen, d.id === '__you');
    if (o.type !== 'spot') { const c = this.parts(d.id)[0]?.c; if (c && d.mid) this.view.carry(d.id, d.mid, c, (o.yaw ?? 0) - (d.was.yaw ?? 0) + (o.wall ? wallYaw(o.wall) - wallYaw(d.was.wall) : 0)); } else this.app.spotMoved();
    S.plan.draw(); this.app.select(d.id, true); this.say(d, o); this.draw();
  }
  say(d, o) { if (d.sticky) return; const L = this.app.len; this.app.hint(d.kind === 'turn' ? 'Turning' : d.kind === 'lift' ? (o.drop != null ? `${L(o.drop)} below the ceiling` : `${L(o.y)} off the floor`) : o.wall ? `${WALLS[o.wall]}, ${L(o.along)} along` : `${L(o.x)} from the left wall, ${L(o.z)} from the back wall`); }
  patchFor(d, o, r, x, y, free, tall) {
    const R = this.scen.room, snap = (v) => (free ? r2(v) : r2(Math.round(v / 0.05) * 0.05)), level = Math.abs(r.f[1]) < 0.18, inX = (v) => r2(clamp(snap(v), 0.05, R.width - 0.05)), inZ = (v) => r2(clamp(snap(v), 0.05, R.depth - 0.05)), inY = (v) => r2(clamp(snap(v), 0, R.height - 0.05)), w = d.was;
    if (d.kind === 'turn') { const q = onPlane(r, 1, d.p[1]); if (!q) return null; const a = Math.atan2(q[0] - o.x, q[2] - o.z) * 180 / Math.PI, s = free ? 1 : 5; return { yaw: ((Math.round(a / s) * s) % 360 + 360) % 360 }; }
    if (d.kind === 'lift' || (tall && d.p && (w.y != null || w.drop != null))) { const by = upLine(r, d.p) - d.up0; return w.drop != null ? { drop: r2(clamp(snap(w.drop - by), 0.15, Math.min(1.2, R.height - 0.3))) } : { y: inY(w.y + by) }; }
    if (o.type === 'spot' && d.sticky) { // right in front of what is there, else in the air at the height it has
      const u = this.first(r); if (u) { const p = along(r, Math.max(0.1, u.t - 0.1)); return { x: inX(p[0]), y: inY(p[1]), z: inZ(p[2]) }; } const a = Math.abs(r.f[0]) > Math.abs(r.f[2]) ? 0 : 2, q = level ? onPlane(r, a, a ? R.depth / 2 : R.width / 2) : onPlane(r, 1, w.y); return q && { x: inX(q[0]), z: inZ(q[2]), ...(level ? { y: inY(q[1]) } : {}) };
    }
    if (o.wall) { // along the walls: the far one the mouse points at, or the near one it hangs on already
      const S = [R.width, R.height, R.depth]; let t0 = 0, t1 = 1e9, in0 = null, out1 = null; for (let a = 0; a < 3; a++) { const n = (0 - r.o[a]) / r.d[a], f = (S[a] - r.o[a]) / r.d[a], lo = Math.min(n, f), hi = Math.max(n, f); if (lo > t0) { t0 = lo; in0 = [a, r.d[a] > 0 ? 0 : 1]; } if (hi < t1) { t1 = hi; out1 = [a, r.d[a] > 0 ? 1 : 0]; } }
      const name = (q) => (q && t0 <= t1 && q[0] !== 1 ? WALL_OF[q[0]][q[1]] : null), near = name(in0), far = name(out1), wall = near === o.wall ? near : far || o.wall, a = wall === 'left' || wall === 'right' ? 0 : 2, q = onPlane(r, a, wall === 'right' ? R.width : wall === 'front' ? R.depth : 0); if (!q) return null; const long = a === 0 ? R.depth : R.width, half = Math.min((o.width ?? o.size ?? 0.5) / 2, long / 2), off = d.p && wall === w.wall ? [w.along - d.p[a === 0 ? 2 : 0], w.y != null ? w.y - d.p[1] : 0] : [0, o.type === 'window' ? -o.height / 2 : 0];
      const tallest = o.type === 'window' ? o.height : 0.3; return { wall, along: r2(clamp(snap(q[a === 0 ? 2 : 0] + off[0]), half, long - half)), ...(w.y != null ? { y: r2(clamp(snap(q[1] + off[1]), o.type === 'window' ? 0 : 0.2, Math.max(0.2, R.height - tallest))) } : {}) };
    }
    if (level) { // seen from the side the floor is only a line: sideways is sideways, up is up
      const a = Math.abs(r.f[0]) > Math.abs(r.f[2]) ? 0 : 2, q = onPlane(r, a, d.p ? d.p[a] : a ? o.z : o.x), g = d.p || [o.x, w.y ?? 0, o.z]; if (!q) return null; const up = q[1] - g[1]; return { ...(a === 0 ? { z: inZ(w.z + q[2] - g[2]) } : { x: inX(w.x + q[0] - g[0]) }), ...(w.y != null && Math.abs(up) > 0.12 ? { y: inY(w.y + up) } : {}) };
    }
    const g = d.p || [w.x, w.y ?? 0, w.z], q = onPlane(r, 1, g[1]); return q && { x: inX(w.x + q[0] - g[0]), z: inZ(w.z + q[2] - g[2]) };
  }
  hover(x, y) {
    if (this.app.S.measure) { if (this.hot) { this.hot = null; this.draw(); } this.view.canvas.style.cursor = ''; return; }
    const g = this.grips().find(q => Math.hypot(q.at[0] - x, q.at[1] - y) < NEAR), u = g ? null : this.under(x, y), was = this.hot; this.hot = u?.id || null; this.view.canvas.style.cursor = g ? { turn: 'grab', lift: 'ns-resize' }[g.kind] : u ? 'move' : ''; if (was !== this.hot) this.draw();
  }

  // ---------- drawing ----------
  // Called for every picture; draws only when something that is drawn here has changed.
  tick() { const c = this.view.cam, S = this.app.S, k = `${c.yaw},${c.pitch},${c.dist},${c.target},${S.sel},${this.hot},${this.view.canvas.clientWidth},${this.view.canvas.clientHeight},${S.at},${!!S.measure}${S.spotNow ? JSON.stringify(S.spotNow) : ''}`; if (k !== this.seen) { this.seen = k; this.draw(); } }
  draw() {
    const cv = this.over, W = this.view.canvas.clientWidth, H = this.view.canvas.clientHeight, dpr = devicePixelRatio || 1, S = this.app.S; if (!W || !H || !S.scen) return; if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const c = cv.getContext('2d'), P = (p) => this.view.project(p); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H);
    const line = (pts, color, w = 1.6, dash = []) => { const q = pts.map(P); if (q.some(p => !p)) return; c.strokeStyle = color; c.lineWidth = w; c.setLineDash(dash); c.beginPath(); q.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke(); c.setLineDash([]); };
    for (const [id, color, w] of [[this.hot !== S.sel ? this.hot : null, 'rgba(255,255,255,0.8)', 1.3], [S.sel, YELLOW, 1.9]]) { const o = id && this.find(id); if (!o || o.type === 'spot') continue; const B = this.parts(id); for (const b of B) { const [f, t] = corners(b); line([...f, f[0]], color, w); line([...t, t[0]], color, w); f.forEach((p, i) => line([p, t[i]], color, w)); } if (id !== S.sel) { const top = B.reduce((a, b) => (b.c[1] + b.h[1] > a.c[1] + a.h[1] ? b : a)), q = P([top.c[0], top.c[1] + top.h[1], top.c[2]]); if (q) this.label(c, q[0], q[1] - 6, id === '__you' ? 'You' : thingName(o), W); } }
    const taken = []; for (const { id, o, p } of this.spots()) {
      const on = id === S.sel, col = on || id === this.hot ? YELLOW : '#ffffff', now = S.spotNow?.[id], e = 0.12; line([[o.x, o.y, o.z], [o.x, 0, o.z]], on ? YELLOW : 'rgba(255,255,255,0.45)', 1.4, [5, 4]); line([[o.x - e, 0, o.z], [o.x + e, 0, o.z]], on ? YELLOW : 'rgba(255,255,255,0.6)', 1.6); line([[o.x, 0, o.z - e], [o.x, 0, o.z + e]], on ? YELLOW : 'rgba(255,255,255,0.6)', 1.6);
      for (const [r, s, w] of [[9, 'rgba(8,12,20,0.75)', 5], [9, col, 2.4]]) { c.strokeStyle = s; c.lineWidth = w; c.beginPath(); c.arc(p[0], p[1], r, 0, 7); c.stroke(); } c.fillStyle = YELLOW; c.beginPath(); c.arc(p[0], p[1], 3.2, 0, 7); c.fill();
      let y = p[1] + 46; while (taken.some(q => Math.abs(q[0] - p[0]) < 170 && Math.abs(q[1] - y) < 25)) y += 26; taken.push([p[0], y]); // labels of spots close together go under each other
      this.label(c, p[0], y, now ? `${this.app.speed(now.speed)}, ${this.app.temp(now.temp)}` : '...', W, o.name && o.name !== 'Air here' ? o.name : '');
    }
    for (const g of this.grips()) { const [x, y] = g.at; c.fillStyle = YELLOW; c.strokeStyle = '#241c05'; c.lineWidth = 1.5; c.beginPath(); if (g.kind === 'lift') { const u = 12; c.moveTo(x, y - u); c.lineTo(x + u * 0.85, y); c.lineTo(x + u * 0.32, y); c.lineTo(x + u * 0.32, y + u * 1.5); c.lineTo(x - u * 0.32, y + u * 1.5); c.lineTo(x - u * 0.32, y); c.lineTo(x - u * 0.85, y); c.closePath(); } else c.arc(x, y, 9, 0, 7); c.fill(); c.stroke(); if (g.kind === 'turn') { c.beginPath(); c.arc(x, y, 4.6, -2.4, 1.6); c.lineWidth = 1.8; c.stroke(); } }
  }
  label(c, x, y, text, W, name = '') { c.font = '600 13px system-ui, sans-serif'; const n = name ? `${name}: ` : '', w = c.measureText(n + text).width + 16; x = clamp(x, w / 2 + 3, W - w / 2 - 3); c.fillStyle = 'rgba(12,15,20,0.9)'; c.beginPath(); c.roundRect(x - w / 2, y - 23, w, 23, 7); c.fill(); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(n + text, x, y - 11); }
}
const WALLS = { left: 'Left wall', right: 'Right wall', back: 'Back wall', front: 'Front wall' };
