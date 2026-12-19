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
    if (['drag', 'dragcoef', 'lift'].includes(scene.measure.what)) assert.ok(b.grid.forceList.length, `${id}: no surface to weigh`);
  });
}
for (const [name, T] of Object.entries(THINGS)) { const m = buildThing(name, {}).mesh, B = m.box || bounds(m); assert.ok(B.hi.every((v, a) => v > B.lo[a]), `${name} has no size`); assert.ok(T.hang || B.lo[1] > -0.12, `${name} sinks into the floor (${B.lo[1]})`); assert.ok(m.pos.every(Number.isFinite), `${name} has broken points`); }
{ // a rough clip gets filled in, and told about
  const { scene, notes } = checkScene({ title: 'x', things: [{ what: 'cow' }, { what: 'cow' }, { what: 'dragon' }], sides: [{ change: { nobody: { hide: true } } }] }); assert.equal(scene.things.length, 2); assert.notEqual(scene.things[0].id, scene.things[1].id); assert.equal(notes.length, 2); assert.equal(scene.place.type, 'room'); }
{ const { scene } = checkScene({ things: [{ id: 'c', what: 'cow' }], sides: [{ label: 'a', change: { c: { hide: true } } }, { label: 'b' }] }); assert.equal(sideOf(scene, 0).things.length, 0); assert.equal(sideOf(scene, 1).things.length, 1); }
console.log(`${IDEAS.length} clips and ${Object.keys(THINGS).length} things are fine`);
