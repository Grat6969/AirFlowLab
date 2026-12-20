// How fine the air of a clip has to be, and how much work that is. Nobody should have to think about this.
import { DETAIL } from './scene.js';

// How big the things in the wind look from the front, in square metres. Counted on a fine screen of its own:
// a coarse grid of air makes thin legs and fins look fatter than they are.
export function outline(meshes, px = 320) {
  const lo = [Infinity, Infinity], hi = [-Infinity, -Infinity], tri = []; for (const { pos, idx, parts } of meshes) for (const q of parts) { if (q.role === 'zone' || q.role === 'look') continue; for (let e = q.start; e < q.start + q.count; e += 3) { const t = []; for (let k = 0; k < 3; k++) { const v = 3 * idx[e + k], y = pos[v + 1], z = pos[v + 2]; t.push(y, z); lo[0] = Math.min(lo[0], y); hi[0] = Math.max(hi[0], y); lo[1] = Math.min(lo[1], z); hi[1] = Math.max(hi[1], z); } tri.push(t); } }
  const size = Math.max(hi[0] - lo[0], hi[1] - lo[1]); if (!(size > 0)) return 0; const h = size / px, w = px + 2, on = new Uint8Array(w * w);
  for (const t of tri) { const a = [0, 1, 2].map(k => [(t[2 * k] - lo[0]) / h, (t[2 * k + 1] - lo[1]) / h]), y0 = Math.max(0, Math.floor(Math.min(a[0][0], a[1][0], a[2][0]))), y1 = Math.min(px, Math.ceil(Math.max(a[0][0], a[1][0], a[2][0]))), z0 = Math.max(0, Math.floor(Math.min(a[0][1], a[1][1], a[2][1]))), z1 = Math.min(px, Math.ceil(Math.max(a[0][1], a[1][1], a[2][1]))), side = (p, q, y, z) => (q[0] - p[0]) * (z - p[1]) - (q[1] - p[1]) * (y - p[0]);
    for (let y = y0; y <= y1; y++) for (let z = z0; z <= z1; z++) { if (on[y * w + z]) continue; const e = side(a[0], a[1], y + 0.5, z + 0.5), f = side(a[1], a[2], y + 0.5, z + 0.5), g = side(a[2], a[0], y + 0.5, z + 0.5); if ((e >= 0 && f >= 0 && g >= 0) || (e <= 0 && f <= 0 && g <= 0)) on[y * w + z] = 1; } }
  let n = 0; for (const v of on) n += v; return n * h * h;
}
// What one side of a clip comes down to: size, fastest air, run-in, how big the thing in the wind is, windows and doors.
export const brief = (b, warm = 0) => ({ dims: b.dims, uChar: b.opts.uChar, uLb: b.opts.uLb, warm, front: b.bodies.length ? outline(b.bodies.map(q => q.mesh)) : 0, gaps: b.holes.map(h => Math.min(h.o.w, h.o.h)), stuck: b.warnings.some(w => /isn't running|too small for this detail/.test(w)) });
const volume = (s) => s.dims[0] * s.dims[1] * s.dims[2];
// Cells a clip can't do without: what is measured in the wind `across` cells wide, every window and door four.
export const cellsNeeded = (sides, across) => Math.max(0, ...sides.map(s => volume(s) / Math.min(s.front ? Math.sqrt(s.front) / across : Infinity, ...s.gaps.map(g => g / 4)) ** 3));
// the work in a whole clip, in cell updates
export function costOf(scene, sides, cells) { let w = 0; for (const s of sides) { const dx = Math.cbrt(volume(s) / cells); w += (scene.time.run + s.warm) / (s.uLb * dx / s.uChar) * cells; } return w; }
// the finest a clip can be for that much work
export function finest(scene, sides, work, lo, hi) { if (costOf(scene, sides, hi) <= work) return hi; for (let k = 0; k < 14; k++) { const m = Math.sqrt(lo * hi); if (costOf(scene, sides, m) <= work) lo = m; else hi = m; } return Math.round(lo); }
// Cells for a video or draft. rate: cell updates a second on this PC, most: what the card holds.
// Automatic is as fine as the card manages in about two and a half minutes, longer only when the clip needs it.
// Whatever the setting, there is always enough for the number the clip shows.
export function cellsFor(detail, scene, sides, rate, most) {
  const top = Math.min(most, 12e6), need = (n) => Math.min(cellsNeeded(sides, n), top);
  if (detail !== 'auto') return Math.round(Math.max(Math.min(DETAIL[detail].cells, most), need(10)));
  return Math.round(Math.max(finest(scene, sides, 150 * rate, 2.2e5, Math.min(top, 6e6)), Math.min(need(16), finest(scene, sides, 900 * rate, 2.2e5, top)), need(10)));
}
// the live picture: the clip at its own speed with half the card's strength
export const liveCells = (scene, sides, rate) => finest(scene, sides, 0.45 * rate * scene.time.clip, 3e4, Math.max(4e5, Math.min(1.5e6, cellsNeeded(sides, 10))));
