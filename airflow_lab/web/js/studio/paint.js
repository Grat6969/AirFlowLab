// Another color or finish for a thing: the same shape, other paint. The color goes on the main
// color of the thing and its shades; tires, windows, spots and stripes stay what they are.

import { FINISH, hex } from './mesh.js';

export const WALL_CODE = { brick: 1, tile: 2, stripe: 3, panel: 4, dots: 5 }; // see the wall patterns in render.js
const luma = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
function hueSat(r, g, b) { const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo; if (d < 1) return [0, 0]; const h = hi === r ? ((g - b) / d) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4; return [h * 60, d / Math.max(hi, 1)]; }
const UNSEEN = new Set(['zone', 'ghost', 'crack']), step = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
// the color that covers most of what can be seen
export function mainColor(mesh) {
  if (mesh.main) return mesh.main; const { pos, idx, col } = mesh, bins = new Map();
  for (const p of mesh.parts) { if (UNSEEN.has(p.role)) continue; const skip = 3 * Math.max(1, Math.floor(p.count / 3 / 12000)); for (let i = p.start; i < p.start + p.count; i += skip) { const A = 3 * idx[i], B = 3 * idx[i + 1], C = 3 * idx[i + 2], q = 4 * idx[i], f = col[q + 3] & 7; if (f === FINISH.glow || f === FINISH.glass) continue; const u = [pos[B] - pos[A], pos[B + 1] - pos[A + 1], pos[B + 2] - pos[A + 2]], v = [pos[C] - pos[A], pos[C + 1] - pos[A + 1], pos[C + 2] - pos[A + 2]], area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) * skip, k = (col[q] >> 5) * 64 + (col[q + 1] >> 5) * 8 + (col[q + 2] >> 5), b = bins.get(k) || bins.set(k, [0, 0, 0, 0]).get(k); b[0] += area; for (let c = 0; c < 3; c++) b[c + 1] += area * col[q + c]; } }
  const top = [...bins.values()].sort((a, b) => b[0] - a[0])[0]; return mesh.main = top && top[0] ? [1, 2, 3].map(c => top[c] / top[0]) : [190, 194, 200];
}
const kept = new WeakMap();
export function painted(mesh, color, finish) {
  const rgb = /^#[0-9a-f]{6}$/i.test(color || '') ? hex(color) : null, fin = FINISH[finish]; if (!mesh || (!rgb && fin === undefined)) return mesh; const key = `${rgb ? color : ''}|${finish || ''}`; let all = kept.get(mesh); if (!all) kept.set(mesh, all = new Map()); if (all.has(key)) return all.get(key);
  const col = new Uint8Array(mesh.col), n = col.length; if (rgb) {
    const M = mainColor(mesh), L = Math.max(8, luma(...M)), [H, S] = hueSat(...M), gray = S < 0.16; for (let i = 0; i < n; i += 4) {
      const r = col[i], g = col[i + 1], b = col[i + 2], f = col[i + 3] & 7; if (f === FINISH.glow || f === FINISH.glass) continue; const l = luma(r, g, b), [h, s] = hueSat(r, g, b), dh = Math.abs(((h - H + 540) % 360) - 180), w = gray ? step(0.34, 0.16, s) * step(0.62, 0.36, Math.abs(l - L) / 255) : step(34, 20, dh) * step(0.1, 0.22, s) * step(0.12, 0.3, l / L); if (w <= 0) continue;
      const k = l / L, to = rgb.map(v => (k <= 1 ? v * (0.25 + 0.75 * k) : v + (255 - v) * Math.min(0.6, 0.7 * (1 - 1 / k)))); for (let c = 0; c < 3; c++) col[i + c] = Math.round(col[i + c] + w * (to[c] - col[i + c]));
    } }
  if (fin !== undefined) for (let i = 3; i < n; i += 4) if ((col[i] & 7) !== FINISH.glow) col[i] = (col[i] & ~7) | fin;
  const out = { ...mesh, col, glassy: fin === undefined ? mesh.glassy : fin === FINISH.glass, main: null }; if (all.size > 40) all.delete(all.keys().next().value); all.set(key, out); return out;
}
