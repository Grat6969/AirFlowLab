// Particles have to be seen in every look, on coarse cells and fine ones, and fade with the opacity slider.
import { gpu, Director, Renderer, env, checkScene, CpuFlow } from './clip.mjs';
const R = new Renderer(gpu); let bad = 0;
const room = { place: { type: 'room', size: [5, 2.6, 4], air: 22 }, things: [{ id: 'f', what: 'boxfan', at: [1.2, 2], turn: 90, y: 0.6 }], measure: { what: 'none' }, time: { run: 4, clip: 3 }, title: '' };
for (const cells of [9000, 90000]) for (const look of ['whole', 'sheet', 'flat']) {
  const { scene } = checkScene({ ...room, show: { what: 'speed', look, range: [0, 2], particles: 1500 } }), D = new Director(gpu, R, env, { FlowType: CpuFlow }); await D.load(scene, { cells, fps: 15, scale: 0.4, tune: false }); for (let k = 0; k <= 30; k++) { D.order(k, false); await D.arrive(k); }
  const at = async (opacity) => { D.relook({ ...scene, show: { ...scene.show, opacity } }); return D.shoot(30)[0].px; }, none = await at(0), seen = []; for (const o of [0.2, 0.6, 1]) { const px = await at(o); let d = 0; for (let i = 0; i < px.length; i += 4) d += Math.abs(px[i] - none[i]) + Math.abs(px[i + 1] - none[i + 1]) + Math.abs(px[i + 2] - none[i + 2]); seen.push(d / px.length); }
  const ok = seen[0] > 0.02 && seen[1] > 1.5 * seen[0] && seen[2] > 1.2 * seen[1]; if (!ok) bad++; console.log(`${ok ? 'ok ' : 'BAD'} ${look}, cells of ${(100 * D.sides[0].b.dx).toFixed(1)} cm: change from no particles at 20/60/100% opacity: ${seen.map(v => v.toFixed(3)).join(' / ')}`); await D.close();
}
process.exit(bad ? 1 : 0);
