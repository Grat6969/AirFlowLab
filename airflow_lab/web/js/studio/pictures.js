// A small picture of any thing. The app's own things have one made in advance (img/things);
// a 3D model someone brought in is drawn here, once.

import { h, icon } from '../ui.js';
import { THINGS } from './things.js';
import { isLibrary, idOf, pictureUrl } from './library.js';

const UNSEEN = new Set(['zone', 'ghost', 'crack']), done = new WeakMap();
// Draw a mesh seen from the front, a little from the right and above, far triangles first.
export function drawMesh(mesh, W = 176, H = 132, az = 32, el = 18) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'), a = az * Math.PI / 180, e = el * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), ce = Math.cos(e), se = Math.sin(e), { pos, idx, col } = mesh, T = [], P = (i) => { const x = pos[i], y = pos[i + 1], z = pos[i + 2], u = ca * x - sa * z, w = sa * x + ca * z; return [u, ce * y - se * w, se * y + ce * w]; }; let total = 0; for (const p of mesh.parts) if (!UNSEEN.has(p.role)) total += p.count / 3; const every = 3 * Math.max(1, Math.floor(total / 26000));
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of mesh.parts) { if (UNSEEN.has(p.role)) continue; for (let i = p.start; i < p.start + p.count; i += every) { const A = P(3 * idx[i]), B = P(3 * idx[i + 1]), C = P(3 * idx[i + 2]), n = [(B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]), (B[2] - A[2]) * (C[0] - A[0]) - (B[0] - A[0]) * (C[2] - A[2]), (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0])], l = Math.hypot(...n) || 1; for (const q of [A, B, C]) { x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); } T.push([A[2] + B[2] + C[2], A, B, C, 0.45 + 0.3 * Math.abs(n[2]) / l + 0.35 * Math.abs(n[1]) / l, 4 * idx[i]]); } }
  if (!T.length) return cv; T.sort((p, q) => p[0] - q[0]); const s = Math.min(0.86 * W / Math.max(x1 - x0, 1e-6), 0.86 * H / Math.max(y1 - y0, 1e-6)), X = (v) => W / 2 + (v - (x0 + x1) / 2) * s, Y = (v) => H / 2 - (v - (y0 + y1) / 2) * s; c.lineWidth = 0.8; for (const [, A, B, C, k, q] of T) { c.fillStyle = c.strokeStyle = `rgb(${Math.min(255, col[q] * k) | 0},${Math.min(255, col[q + 1] * k) | 0},${Math.min(255, col[q + 2] * k) | 0})`; c.beginPath(); c.moveTo(X(A[0]), Y(A[1])); c.lineTo(X(B[0]), Y(B[1])); c.lineTo(X(C[0]), Y(C[1])); c.closePath(); c.fill(); c.stroke(); } return cv;
}
const SIGNS = { '@speed': 'air', '@temp': 'heat', '@smoke': 'smoke', '@point': 'target', '@window': 'window', '@door': 'door', '@hole': 'target', '@arrow': 'arrow', '@emoji': 'smile', '@ring': 'ring', '@text': 'tag' };
export function pictureOf(what, models = {}, cls = 'pic') {
  if (SIGNS[what]) return h('span', { class: cls }, icon(SIGNS[what], cls === 'pic' ? 20 : 34)); if (THINGS[what]) return h('img', { class: cls, src: `/static/img/things/${what}.jpg`, alt: '', loading: 'lazy', onerror: (e) => e.target.replaceWith(h('span', { class: cls }, icon('cube', 20))) });
  if (isLibrary(what)) return h('img', { class: cls, src: pictureUrl(idOf(what)), alt: '', loading: 'lazy', onerror: (e) => e.target.replaceWith(h('span', { class: cls }, icon('cube', 20))) });
  const m = models[what.replace(/^model:/, '')]; if (!m) return h('span', { class: cls }, icon('cube', 20)); if (!done.has(m)) done.set(m, drawMesh(m).toDataURL('image/png')); return h('img', { class: cls, src: done.get(m), alt: '' });
}
