// ACs, heaters, PCs and a flush: the card works out their feedback by itself (VENT, FIX passes).
// Run the same little rooms on the card and on the CPU twin and compare air, warmth and feedback.
import { gpu, Flow, CpuFlow } from './gpu.mjs'; import { checkScene, buildSide } from '../../airflow_lab/web/js/studio/scene.js';
const rooms = { heater: [[2.4, 2, 2], { at: [0.7, 1], turn: 90, y: 0.4 }], windowac: [[2.6, 2.1, 2], { at: [0.28, 1], turn: 90, y: 1.1 }], minisplit: [[2.6, 2.4, 2], { at: [0.13, 1], turn: 90, y: 1.8 }], pctower: [[1.8, 1.6, 1.6], { at: [0.7, 0.8], turn: 270, y: 0.3 }], toilet: [[1.6, 2, 1.6], { at: [0.8, 0.5] }] };
const only = process.argv[2]?.split(','), cells = +(process.argv[3] || 40000), secs = +(process.argv[4] || 2.5); let bad = 0;
for (const [what, [size, put]] of Object.entries(rooms)) {
  if (only && !only.includes(what)) continue; const { scene } = checkScene({ place: { type: 'room', size, air: 24 }, things: [{ id: 'd', what, ...put }], measure: { what: 'none' } });
  const make = (F) => { const b = buildSide(scene, 0, { cells }); return { b, f: new F(gpu, b.grid, b.opts, b.air) }; }, A = make(Flow), B = make(CpuFlow), list = []; A.b.grid.cells.forEach((w, c) => { if (!((w >>> 18) & 3)) list.push(c); }); const L = Uint32Array.from(list), pa = A.f.makeProbe(L), pb = B.f.makeProbe(L), n = Math.round(secs / A.f.dt);
  for (let k = 0; k < n; k += 25) { A.f.step(Math.min(25, n - k)); await A.f.done(); } B.f.step(n); const a = await pa(), b = await pb(), off = (from, to, base = 0) => { let d = 0, s = 0; for (let e = 0; e < list.length; e++) for (let q = from; q < to; q++) { d += (a[8 * e + q] - b[8 * e + q]) ** 2; s += (b[8 * e + q] - base) ** 2; } return Math.sqrt(d / Math.max(s, 1e-30)); };
  const va = await A.f.ventsNow(), vb = await B.f.ventsNow(), air = off(0, 3), heat = off(4, 5, 24), smoke = off(5, 6), txt = (v) => v.map(q => `intake ${q.T.toFixed(3)} C, pressure ${(1e4 * q.p).toFixed(3)}e-4, push ${q.got.toFixed(4)}, help ${q.help.toFixed(4)}`).join('; ');
  const gap = Math.max(0, ...va.map((q, i) => Math.max(Math.abs(q.T - vb[i].T) / 2, Math.abs(q.got - vb[i].got) / Math.max(1e-3, Math.abs(vb[i].got)), Math.abs(q.help - vb[i].help) / Math.max(1e-3, A.b.air.vents[i].aim)))); const ok = air < 0.03 && (heat < 0.03 || !Number.isFinite(heat)) && smoke < 0.03 && gap < 0.02; if (!ok) bad++;
  console.log(`${ok ? 'ok ' : 'BAD'} ${what}: ${n} steps of ${A.f.n} cells, dx ${(100 * A.b.dx).toFixed(1)} cm. relative difference air ${air.toExponential(1)} heat ${heat.toExponential(1)} smoke ${smoke.toExponential(1)}\n      card ${txt(va)}\n      twin ${txt(vb)}`);
}
process.exit(bad ? 1 : 0);
