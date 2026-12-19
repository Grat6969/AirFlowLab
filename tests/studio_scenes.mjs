// Every ready-made clip and every thing must build without a graphics card: things land where
// they should, touch air, and the checker keeps its promises.
import assert from 'node:assert/strict';
const J = new URL('../airflow_lab/web/js/studio/', import.meta.url);
const { IDEAS } = await import(new URL('ideas.js', J)); const { THINGS, buildThing } = await import(new URL('things.js', J)); const { checkScene, buildSide, sharedDomain, sideOf } = await import(new URL('scene.js', J)); const { KIND } = await import(new URL('flow.js', J)); const { bounds } = await import(new URL('mesh.js', J));
assert.equal(new Set(IDEAS.map(i => i.id)).size, IDEAS.length, 'two ideas share an id');
for (const { id, scene: raw } of IDEAS) {
  const { scene, notes } = checkScene(raw); assert.deepEqual(notes, [], id); assert.deepEqual(checkScene(scene).scene, scene, `${id}: checking twice changes it`); const shared = sharedDomain(scene, {});
  scene.sides.forEach((_, k) => {
    const b = buildSide(scene, k, { cells: 120000, ...(shared || {}) }); assert.ok(b.fluidCells > 20000, `${id} ${k}: hardly any air`); assert.ok(b.opts.dt > 0 && Number.isFinite(b.opts.uChar), id);
    for (const p of b.probes) assert.ok(p.list.length, `${id} side ${k}: nothing to measure (${b.warnings.join(' ')})`);
    for (const c of b.probes.flatMap(p => p.list.slice(0, 200))) assert.equal((b.grid.cells[c] >>> 18) & 3, KIND.FLUID, `${id}: measuring inside something solid`);
    if (['drag', 'dragrel', 'dragcoef', 'lift'].includes(scene.measure.what)) assert.ok(b.grid.forceList.length, `${id}: no surface to weigh`);
    if (b.tunnel) { const { nx, ny, cells, mats } = b.grid, st = [1, nx, nx * ny]; cells.forEach((w, c) => { if ((w >>> 18) & 3 || !mats[16 * ((w >>> 21) & 1023) + 12]) return; for (let z = -1; z < 2; z++) for (let y = -1; y < 2; y++) for (let x = -1; x < 2; x++) assert.ok(!(x && y && z) && b.solidOf[c + x + y * st[1] + z * st[2]] ? false : true, `${id}: the moving road touches the thing on it`); }); }
  });
}
for (const [name, T] of Object.entries(THINGS)) { const m = buildThing(name, {}).mesh, B = m.box || bounds(m); assert.ok(B.hi.every((v, a) => v > B.lo[a]), `${name} has no size`); assert.ok(T.hang || B.lo[1] > -0.12, `${name} sinks into the floor (${B.lo[1]})`); assert.ok(m.pos.every(Number.isFinite), `${name} has broken points`); }
{ // a rough clip gets filled in, and told about
  const { scene, notes } = checkScene({ title: 'x', things: [{ what: 'cow' }, { what: 'cow' }, { what: 'dragon' }], sides: [{ change: { nobody: { hide: true } } }] }); assert.equal(scene.things.length, 2); assert.notEqual(scene.things[0].id, scene.things[1].id); assert.equal(notes.length, 2); assert.equal(scene.place.type, 'room'); }
{ const { scene } = checkScene({ things: [{ id: 'c', what: 'cow' }], sides: [{ label: 'a', change: { c: { hide: true } } }, { label: 'b' }] }); assert.equal(sideOf(scene, 0).things.length, 0); assert.equal(sideOf(scene, 1).things.length, 1); }
// everything that blows through a grille: draws in what it blows out, with the push of the real one
for (const what of ['windowac', 'minisplit', 'heater', 'pctower', 'ufo']) for (const cells of [40000, 150000, 400000]) for (const turn of [0, 90, 200]) {
  const { scene } = checkScene({ place: { type: 'room', size: what === 'ufo' ? [12, 8, 12] : [5, 2.6, 4], air: 25 }, things: [{ id: 'd', what, at: what === 'ufo' ? [6, 6] : [2.5, 2], y: what === 'ufo' ? 4 : 1.2, turn, opts: what === 'ufo' ? { thrust: 15 } : {} }] }), b = buildSide(scene, 0, { cells }), v = b.air.vents[0], tag = `${what} at ${cells} cells, turned ${turn}`;
  assert.ok(v, `${tag}: isn't running (${b.warnings.join(' ')})`); const g = b.grid, st = [1, g.nx, g.nx * g.ny], flux = { [v.out.m]: 0, [v.in.m]: 0 }; b.air.at(5);
  g.cells.forEach((w, c) => { if (((w >>> 18) & 7) !== KIND.INLET) return; const m = (w >>> 21) & 1023, u = [0, 1, 2].map(a => g.mats[16 * m + a] * b.vs); for (let a = 0; a < 3; a++) for (const s of [1, -1]) if (((g.cells[c + s * st[a]] >>> 18) & 3) === KIND.FLUID) flux[m] += s * u[a] * g.dx ** 2; });
  assert.ok(Math.abs(flux[v.out.m] / v.flow - 1) < 0.02, `${tag}: blows ${flux[v.out.m].toFixed(4)} instead of ${v.flow.toFixed(4)} m3/s`); assert.ok(Math.abs(flux[v.in.m] / -v.flow - 1) < 0.02, `${tag}: draws ${flux[v.in.m].toFixed(4)} but blows ${v.flow.toFixed(4)} m3/s`); if (cells > 100000) assert.ok(v.aim > 0, `${tag}: no place to measure its jet`);
}
// the sentence on the result card says what the numbers say
const { Director } = await import(new URL('director.js', J)); const say = (what, best, vals, labels, units = 'us') => { const D = Object.create(Director.prototype); D.scene = { measure: { what, best, say: '' }, units, sides: labels.map(label => ({ label, add: [] })), things: [], time: { run: 10 }, result: '' }; D.frames = D.k = 10; D.sides = vals.map(v => ({ value: v, hist: Array.from({ length: 40 }, (_, k) => [k / 4, v]) })); return D.resultText(); };
for (const [args, want] of [[['temp', 'low', [30, 31], ['A', 'B']], 'A: 1.8°F cooler'], [['temp', 'low', [30, 30.1], ['A', 'B']], 'Basically a tie: 0.2°F apart'], [['roomtemp', 'high', [5, 9, 9.1], ['A', 'B', 'C']], 'C and B: too close to call'], [['speed', 'low', [10, 4], ['A', 'B']], 'B: 60% less wind'], [['speed', 'high', [2, 0.01], ['A', 'B']], 'B: almost no breeze'], [['drag', 'low', [300, 180], ['A', 'B']], 'B: 40% less drag'], [['dragcoef', 'high', [1.3, 0.4, 0.6], ['A', 'B', 'C']], 'A wins: 1.30'], [['smoke', 'low', [0.2, 0.001], ['A', 'B']], 'B: almost none'], [['smoke', 'low', [0.3, 0.1], ['A', 'B']], 'B: 3× less'], [['smoke', 'low', [0.00001, 0.001, 0], ['A', 'B', 'C']], 'C and A: too close to call'], [['speed', 'high', [0.04, 0.02], ['A', 'B']], 'Too close to call']]) assert.equal(say(...args), want);
{ // a gap smaller than the wobble is not a win
  const D = Object.create(Director.prototype); D.scene = { measure: { what: 'temp', best: 'low', say: '' }, units: 'us', sides: [{ label: 'A', add: [] }, { label: 'B', add: [] }], things: [], time: { run: 10 }, result: '' }; D.frames = D.k = 10; D.sides = [0, 1].map(i => ({ value: 30, hist: Array.from({ length: 300 }, (_, k) => [k / 30, 30 + 0.4 * i + 3 * Math.sin(k / 9 + i)]) })); assert.equal(D.winner(), -1); }
console.log(`${IDEAS.length} clips and ${Object.keys(THINGS).length} things are fine`);
