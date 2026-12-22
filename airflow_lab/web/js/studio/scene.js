// A clip as plain data, checked and filled in, then turned into solver cells,
// materials, drawing surfaces and things to measure.
//
// Room coordinates in metres: x left to right, y up, z from the back wall (0)
// toward the viewer. turn: 0 faces the viewer, 90 faces right, 180 faces away,
// 270 faces left. Wind always blows left to right (+x).

import { spinUp, KIND, MAT, MAX_MATS, AIR, C, cellWord, buildForceList, markSmooth } from './flow.js';
import { THINGS, buildThing, optionsOf } from './things.js';
import { Builder, transformed, mul, move, rot, scaleM, fillInside, fillSheet, fillSolid, bounds, hex } from './mesh.js';
import { checkLooks, thingLooks } from './looks.js';
import { painted, WALL_CODE } from './paint.js';
import { nameOf } from './library.js';

export const MAX_PARTICLES = 50000, OPACITY = 0.6; // most particles a picture can have; how solid they are unless someone says otherwise (0 gone, 1 nothing shows through)
export const DETAIL = { // air cells per side of the clip; effort.js turns them into what a clip really gets
  auto: { label: 'Automatic', cells: 1.4e6 },
  draft: { label: 'Draft (quick look)', cells: 0.22e6 }, good: { label: 'Good', cells: 1.4e6 }, best: { label: 'Best', cells: 4e6 }, max: { label: 'Max (slow)', cells: 10e6 },
};
export const SHOW = {
  heat: { label: 'Temperature', scale: 'heat' }, smoke: { label: 'Smoke, steam, smell', scale: 'smoke' }, speed: { label: 'Air speed', scale: 'speed' }, pressure: { label: 'Pressure and wake', scale: 'pressure' },
};
export const LOOK = { whole: 'Whole room', sheet: 'One sheet, in 3D', flat: 'One sheet, flat' };
const OLD_LOOK = { smoke: 'whole', slice: 'flat' }; // names from 0.2.0; its '3d' was a sheet nobody had asked for, unless they said where to cut
export const MEASURE = {
  temp: 'Air temperature at a spot', roomtemp: 'Average room temperature', speed: 'Air speed at a spot', smoke: 'Smoke or smell at a spot', escaped: 'Share of smoke that got out', drag: 'Drag', dragrel: 'Drag compared with the first side', dragcoef: 'Drag coefficient (shape only)', lift: 'Lift', none: 'Nothing',
};
export const SPOT = ['temp', 'speed', 'smoke']; // measured at a spot that can be placed
export const FLOORS = { wood: ['#8b6a4a', 1], tile: ['#8f959e', 2], concrete: ['#6d737d', 0], carpet: ['#6a6f86', 0], road: ['#3b3f47', 0], grass: ['#4b7040', 0], snow: ['#cfd9e4', 0], sand: ['#c2a878', 0], studio: ['#3a4150', 0],
  parquet: ['#a3794e', 3], checker: ['#e9e6dd', 4], marble: ['#dcd8d1', 5], brick: ['#94533f', 6], dirt: ['#6f5239', 7], water: ['#1d6c9c', 8], ice: ['#bfe3f2', 5], lava: ['#d2481a', 9], moon: ['#8d9096', 10], mars: ['#a9572f', 10], disco: ['#8a7cff', 11], white: ['#eceff2', 0] }; // [color, pattern: see fsFloor in render.js]. Only drawn: the air sees a floor
const num = (v, d, lo = -1e6, hi = 1e6) => { v = typeof v === 'string' && v.trim() !== '' ? +v : v; return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
const str = (v, d, n = 200) => (typeof v === 'string' ? v.slice(0, n) : d);
const pick = (v, list, d) => (list.includes(v) ? v : d);
const clone = (v) => JSON.parse(JSON.stringify(v));

// ---------- checking ----------
// models: { name: mesh } for imported shapes ("what": "model:NAME")
export function checkScene(raw, models = {}) {
  const notes = [], s = raw && typeof raw === 'object' ? clone(raw) : {}; const p = s.place || {}, type = pick(p.type, ['room', 'outdoors', 'road', 'tunnel'], 'room');
  const out = { v: 2, name: str(s.name, '', 80), title: str(s.title, 'Untitled clip', 160), question: str(s.question, '', 160) };
  const size = Array.isArray(p.size) && p.size.length === 3 && p.size.every(v => num(v, 0) > 0) ? p.size.map(v => num(v, 4, 0.3, 400)) : null;
  out.place = {
    type, size: size || (type === 'room' ? [5, 2.6, 4] : null), air: num(p.air, 21, -50, 60), outside: num(p.outside, num(p.air, 21, -50, 60), -50, 60), walls: p.walls === undefined || p.walls === null || p.walls === 'insulated' || p.walls === '' ? 'insulated' : num(p.walls, 21, -50, 90),
    floor: pick(p.floor, Object.keys(FLOORS), type === 'road' ? 'road' : type === 'tunnel' ? 'studio' : type === 'outdoors' ? 'grass' : 'wood'), wallColor: /^#[0-9a-f]{6}$/i.test(p.wallColor || '') ? p.wallColor : '#59606e', wind: num(p.wind, type === 'road' || type === 'tunnel' ? 27 : 0, 0, 90), roof: p.roof !== false,
    openings: (Array.isArray(p.openings) ? p.openings : []).map(o => ({ wall: pick(o?.wall, ['left', 'right', 'back', 'front', 'ceiling'], 'left'), at: num(o?.at, 1.5, 0, 400), y: num(o?.y, o?.kind === 'door' ? 0 : 0.9, 0, 400), w: num(o?.w, 0.9, 0.02, 400), h: num(o?.h, o?.kind === 'door' ? 2.05 : 1.2, 0.02, 400), kind: pick(o?.kind, ['window', 'door', 'hole'], 'window'), id: str(o?.id, '', 40) })),
  };
  // Things whose 3D model can't be opened (the library is still coming, a file is missing) are kept aside in
  // `lost` with everything that belongs to them, so saving the clip never drops them. Back they go, and see.
  const lost = []; for (const q of Array.isArray(s.lost) ? s.lost : []) { if (!q?.t || typeof q.t !== 'object') continue; const k = num(q.side, null), S = Array.isArray(s.sides) ? s.sides : []; if (k === null) s.things = [...(Array.isArray(s.things) ? s.things : []), q.t]; else if (S[k]) S[k].add = [...(S[k].add || []), q.t]; for (const [j, c] of Object.entries(q.change || {})) if (S[j]) S[j].change = { ...S[j].change, [q.t.id]: c }; }
  const known = new Set((Array.isArray(s.lost) ? s.lost : []).map(q => q?.t?.what));
  const ids = new Set(); const thing = (t, side = null) => {
    if (!t || typeof t !== 'object') return null; let what = str(t.what, ''); const model = what.startsWith('model:') ? what.slice(6) : null;
    if (!model && !THINGS[what]) { notes.push(`There is no thing called "${what}", so I left it out.`); return null; } if (model && !models[model]) { if (!known.has(what)) notes.push(`The 3D model "${model[0] === '@' ? nameOf(what) || model : model}" can't be opened, so it is left out for now.`); if (lost.length < 80) { let id = str(t.id, '', 40) || 'lost'; for (let n = 2; ids.has(id); n++) id = `${str(t.id, '', 30) || 'lost'}${n}`; ids.add(id); lost.push({ t: { ...t, id }, ...(side === null ? {} : { side }) }); } return null; }
    let id = str(t.id, '', 40) || what.replace(/[^a-z0-9]/gi, '').slice(0, 20) || 'thing'; if (ids.has(id)) { let n = 2; while (ids.has(id + n)) n++; id += n; } ids.add(id);
    const at = Array.isArray(t.at) ? t.at : [0, 0]; const dflt = model ? null : THINGS[what].heat || null; let heat = t.heat === undefined ? dflt : t.heat;
    if (heat && typeof heat === 'object') heat = heat.temp !== undefined && heat.temp !== null ? { temp: num(heat.temp, 30, -80, 1500) } : { watts: num(heat.watts, 0, -20000, 5e6), radiant: num(heat.radiant, 0.3, 0, 1) }; else heat = null;
    return { id, what, at: [num(at[0], 0), num(at.length > 2 ? at[2] : at[1], 0)], y: t.y === undefined || t.y === null ? (at.length > 2 ? num(at[1], 0) : null) : num(t.y, 0), on: typeof t.on === 'string' ? t.on.slice(0, 40) : null, turn: num(t.turn, type === 'road' || type === 'tunnel' ? 270 : 0), tip: num(t.tip, 0), roll: num(t.roll, 0), size: num(t.size, 1, 0.01, 100), opts: model ? {} : optionsOf(what, t.opts || {}), heat, smoke: num(t.smoke, 0, 0, 100), hide: t.hide === true, fill: t.fill !== 'hollow' ? 'solid' : 'hollow', label: str(t.label, '', 60), ...thingLooks(t) };
  };
  out.things = (Array.isArray(s.things) ? s.things : []).map(t => thing(t)).filter(Boolean).slice(0, 80);
  let sides = Array.isArray(s.sides) && s.sides.length ? s.sides : [{ label: '' }]; if (sides.length > 4) { notes.push('A clip can compare up to four sides; I kept the first four.'); sides = sides.slice(0, 4); }
  out.sides = sides.map((q, k) => { const keep = new Set(ids); const r = { label: str(q?.label, sides.length > 1 ? `Side ${'ABCD'[k]}` : '', 60), change: {}, add: (Array.isArray(q?.add) ? q.add : []).map(t => thing(t, k)).filter(Boolean) }; ids.clear(); for (const i of keep) ids.add(i); for (const [id, c] of Object.entries(q?.change || {})) { const away = lost.find(z => z.t.id === id && z.side === undefined); if (away && c && typeof c === 'object') { (away.change ||= {})[k] = clone(c); continue; } if (id !== 'place' && !out.things.some(t => t.id === id)) { notes.push(`Side ${'ABCD'[k]} changes "${id}", but nothing has that id.`); continue; } if (c && typeof c === 'object') r.change[id] = clone(c); } return r; });
  const w = s.show || {}, what = pick(w.what, Object.keys(SHOW), type === 'road' || type === 'tunnel' ? 'speed' : 'heat'), cam = w.camera || {};
  out.show = { what, look: pick(OLD_LOOK[w.look] || (w.look === '3d' && num(w.slice?.at, null) !== null ? 'sheet' : w.look), Object.keys(LOOK), 'whole'), particles: w.streaks === false ? 0 : num(w.particles, null, 0, MAX_PARTICLES), opacity: num(w.opacity, OPACITY, 0, 1), dots: pick(w.dots, ['air', 'white'], 'air'), haze: num(w.haze, 1, 0, 3), range: Array.isArray(w.range) && w.range.length === 2 && w.range.every(v => num(v, null) !== null) ? w.range.map(Number) : null, scale: str(w.scale, SHOW[what].scale, 20),
    slice: w.slice === false ? false : { axis: pick(w.slice?.axis, ['x', 'y', 'z'], 'z'), at: num(w.slice?.at, null) }, camera: { az: num(cam.az, null), el: num(cam.el, null, -20, 90), zoom: num(cam.zoom, 1, 0.2, 20), orbit: num(cam.orbit, 6, 0, 360), lens: pick(cam.lens, ['normal', 'wide', 'flat'], 'normal') }, cut: w.cut === true, layout: pick(w.layout, ['auto', 'stack', 'side', 'grid'], 'auto') };
  const m = s.measure || {}; out.measure = { what: pick(m.what, Object.keys(MEASURE), type === 'road' || type === 'tunnel' ? 'drag' : 'roomtemp'), at: Array.isArray(m.at) && m.at.length === 3 ? m.at.map(v => num(v, 0)) : str(m.at, '', 40) || null, radius: num(m.radius, 0.2, 0.01, 50), say: str(m.say, '', 60), best: pick(m.best, ['low', 'high', 'none'], m.what === 'roomtemp' || m.what === 'temp' ? 'none' : 'low'), from: str(m.from, '', 40) || null };
  const t = s.time || {}; out.time = { run: num(t.run, type === 'road' || type === 'tunnel' ? 1.5 : 60, 0.0005, 7200), clip: num(t.clip, 12, 3, 60), warm: num(t.warm, type === 'road' || type === 'tunnel' ? null : 0, 0, 3600), hold: num(t.hold, 2.5, 0, 10) };
  out.units = pick(s.units, ['us', 'metric'], 'us'); out.detail = pick(s.detail, Object.keys(DETAIL), 'auto'); out.note = str(s.note, '', 160); out.result = str(s.result, '', 160); out.caption = str(s.caption, '', 2200); out.comment = s.comment && (s.comment.text || s.comment.user) ? { user: str(s.comment.user, '', 60), text: str(s.comment.text, '', 200) } : null; out.beats = (Array.isArray(s.beats) ? s.beats : []).slice(0, 12).map(b => ({ at: num(b?.at, 0, 0, 60), text: str(b?.text, '', 90), for: num(b?.for, 2, 0.3, 20) })).filter(b => b.text); out.theme = str(s.theme, 'night', 20); checkLooks(s, out); if (lost.length) out.lost = lost;
  return { scene: out, notes };
}

// The place and things of one side, with its changes applied.
export function sideOf(scene, k) {
  const s = scene.sides[k], place = { ...clone(scene.place), ...(s.change.place || {}) }, things = [];
  for (const t of scene.things) { const c = s.change[t.id], q = c ? { ...clone(t), ...clone(c), opts: c.opts ? optionsOf(t.what, { ...t.opts, ...c.opts }) : t.opts } : clone(t); if (!q.hide) things.push(q); }
  for (const t of s.add) if (!t.hide) things.push(clone(t)); return { label: s.label, place, things };
}

// ---------- placing things ----------
function meshOf(t, models) { const q = t.what.startsWith('model:') ? { mesh: models[t.what.slice(6)], T: { label: nameOf(t.what) || t.what.slice(6) }, o: {} } : buildThing(t.what, t.opts); return t.color || t.finish ? { ...q, mesh: painted(q.mesh, t.color, t.finish) } : q; }
// Rest height: on the floor, on another thing ("on": id), hanging from the ceiling, or at y.
function matrixOf(t, side, models, off) {
  const { T, o } = meshOf(t, models); let y = t.y;
  if (y === null) { y = 0; if (T.hang && side.place.size) y = side.place.size[1] - 0.35; const u = t.on && side.things.find(q => q.id === t.on); if (u) { const b = meshOf(u, models), uT = b.T; y = (u.y || 0) + Math.max(0, (uT.seat ?? b.mesh.box?.hi[1] ?? b.mesh.size?.[1] ?? 0) * u.size - (T.lap?.(o) || 0) * t.size); } }
  let m = mul(move(t.at[0] + off[0], y + off[1], t.at[1] + off[2]), rot('y', t.turn)); if (t.tip) m = mul(m, rot('x', t.tip)); if (t.roll) m = mul(m, rot('z', t.roll)); return mul(m, scaleM(t.size));
}
const dirOf = (m, d) => { const v = [m[0] * d[0] + m[1] * d[1] + m[2] * d[2], m[4] * d[0] + m[5] * d[1] + m[6] * d[2], m[8] * d[0] + m[9] * d[1] + m[10] * d[2]], l = Math.hypot(...v) || 1; return v.map(q => q / l); };
export const pointOf = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];
// and back: a place in the room, as seen from the thing that m puts there
export const pointIn = (m, p) => { const d = [p[0] - m[3], p[1] - m[7], p[2] - m[11]], k = m[0] ** 2 + m[4] ** 2 + m[8] ** 2 || 1; return [0, 1, 2].map(a => (m[a] * d[0] + m[4 + a] * d[1] + m[8 + a] * d[2]) / k); };
const HEAD = { stand: [0, 1.62, 0.22], arms: [0, 1.62, 0.22], sit: [0, 1.22, 0.24], lie: [0, 0.32, -0.74] };

// The simulated box for a side: { L: size, off: where room (0,0,0) sits in it, pads }
export function domainOf(side, models) {
  const p = side.place;
  if (p.type === 'room') { const pads = { left: 0, right: 0, back: 0, front: 0, ceiling: 0 }; for (const o of p.openings) pads[o.wall] = Math.max(pads[o.wall], Math.min(1.4, Math.max(0.6, 0.55 * Math.max(o.h, Math.min(o.w, 2))))); const t = Math.max(0.1, 0.02 * Math.max(...p.size)); for (const k in pads) if (pads[k]) pads[k] += t; return { L: [p.size[0] + pads.left + pads.right, p.size[1] + pads.ceiling, p.size[2] + pads.back + pads.front], off: [pads.left, 0, pads.back], pads, wall: t }; }
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const t of side.things) { const { mesh } = meshOf(t, models), m = matrixOf(t, side, models, [0, 0, 0]), b = mesh.box || bounds(mesh); for (let c = 0; c < 8; c++) { const q = pointOf(m, [c & 1 ? b.hi[0] : b.lo[0], c & 2 ? b.hi[1] : b.lo[1], c & 4 ? b.hi[2] : b.lo[2]]); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a]); hi[a] = Math.max(hi[a], q[a]); } } }
  if (lo[0] > hi[0]) { lo.fill(-0.5); hi.fill(0.5); lo[1] = 0; hi[1] = 1; }
  const S = hi.map((v, a) => Math.max(v - lo[a], 0.002)); // an ant is 4 mm high
  if (p.size) { if (p.type === 'outdoors' || p.type === 'road') return { L: [...p.size], off: [p.size[0] / 2, 0, p.size[2] / 2], pads: null }; return { L: [...p.size], off: p.size.map(v => v / 2), pads: null }; }
  const f = Math.sqrt(S[1] * S[2]); // frontal scale
  if (p.type === 'outdoors' && !p.wind) { const g = Math.max(S[0], S[2], 0.6 * S[1]) * 1.1 + 1.2 * f; return { L: [S[0] + 2 * g * 0.7, S[1] * 1.15 + 2.2 * g, S[2] + 2 * g * 0.7], off: [-lo[0] + g * 0.7, 0, -lo[2] + g * 0.7], pads: null }; }
  const up = 1.6 * f + 0.15 * S[0], down = 3.4 * f + 0.35 * S[0], sideGap = 1.35 * f + 0.35 * S[2];
  if (p.type === 'tunnel') return { L: [S[0] + up + down, S[1] + 2 * (1.35 * f + 0.3 * S[1]), S[2] + 2 * sideGap], off: [-lo[0] + up, -lo[1] + 1.35 * f + 0.3 * S[1], -lo[2] + sideGap], pads: null };
  return { L: [S[0] + up + down, hi[1] + 1.9 * f + 0.4 * S[1], S[2] + 2 * sideGap], off: [-lo[0] + up, 0, -lo[2] + sideGap], pads: null };
}

// ---------- setting up one side ----------
// Where everything stands, without working out any air: enough to draw the set and to find
// what the mouse points at. prev: an earlier layOut of this side; things that have not moved
// since keep their mesh, so dragging stays quick.
export function layOut(scene, k, { models = {}, L = null, off = null, prev = null } = {}) {
  const side = sideOf(scene, k), p = side.place, M = scene.measure, D = L ? { ...domainOf(side, models), L, off } : domainOf(side, models);
  const placed = side.things.map((t, i) => { const b = meshOf(t, models), m = matrixOf(t, side, models, D.off), old = prev?.placed.find(q => q.t.id === t.id && q.base === b.mesh && q.fill === t.fill && q.m.every((v, a) => v === m[a])); if (old) return { ...old, t, i: i + 1, T: b.T, o: b.o }; const mesh = transformed(b.mesh, m); if (t.what.startsWith('model:') && t.fill === 'solid') mesh.parts = mesh.parts.map(q => ({ ...q, messy: true })); return { t, i: i + 1, m, base: b.mesh, fill: t.fill, mesh, T: b.T, o: b.o, box: bounds(mesh) }; });
  const roomBox = p.type === 'room' ? { lo: [...D.off], hi: p.size.map((v, a) => v + D.off[a]) } : { lo: [0, 0, 0], hi: [...D.L] };
  const holes = p.openings.map(o => { const a = { left: 0, right: 0, back: 2, front: 2, ceiling: 1 }[o.wall], along = a === 0 ? 2 : 0, box = { lo: [0, 0, 0], hi: [0, 0, 0] }, i0 = D.off[a] + (o.wall === 'right' || o.wall === 'front' || o.wall === 'ceiling' ? p.size[a] : 0); box.lo[a] = i0 - 0.6; box.hi[a] = i0 + 0.6; box.lo[along] = D.off[along] + o.at - o.w / 2; box.hi[along] = D.off[along] + o.at + o.w / 2; if (o.wall === 'ceiling') { box.lo[2] = D.off[2] + o.y - o.h / 2; box.hi[2] = D.off[2] + o.y + o.h / 2; } else { box.lo[1] = o.y; box.hi[1] = o.y + o.h; } return { o, a, box }; });
  // the spot that is measured: a person's face, just above a thing, or a place of its own
  const spot = (at) => { if (Array.isArray(at)) return at.map((v, a) => v + D.off[a]); const q = placed.find(r => r.t.id === at); if (!q) return null; if (q.t.what === 'person') return pointOf(q.m, HEAD[q.o.pose]); const b = q.box; return [(b.lo[0] + b.hi[0]) / 2, b.hi[1] + 0.15 * q.t.size, (b.lo[2] + b.hi[2]) / 2]; };
  const mark = SPOT.includes(M.what) ? spot(M.at) || D.off.map((v, a) => v + (p.size ? p.size[a] / 2 : 0)) : null;
  const surfaces = [], E = p.type === 'room' ? 0 : Math.max(...D.L) * 0.6; if (p.type !== 'tunnel') { const F = new Builder(), a = p.type === 'room' ? roomBox.lo : [-E, 0, -E], b = p.type === 'room' ? roomBox.hi : [D.L[0] + E, 0, D.L[2] + E]; F.color(p.floorColor || FLOORS[p.floor][0]).boxC((a[0] + b[0]) / 2, -0.004 * Math.max(...D.L), (a[2] + b[2]) / 2, b[0] - a[0], 0.008 * Math.max(...D.L), b[2] - a[2]); surfaces.push({ mesh: F.done(), kind: 'floor' }); }
  if (p.type === 'room') surfaces.push(...wallMeshes(p, D, holes)); for (const q of placed) surfaces.push({ mesh: q.mesh, kind: 'thing', id: q.t.id });
  return { side, D, placed, roomBox, holes, spot, mark, surfaces };
}

// Returns { grid, opts (for Flow), surfaces (to draw), dims, dx, off, air (changes over time), probes, warnings, boxes }
export function buildSide(scene, k, { models = {}, cells = null, L = null, off = null } = {}) {
  const set = layOut(scene, k, { models, L, off }), { side, D, roomBox, holes, spot, mark, surfaces } = set, p = side.place, warnings = []; const tunnel = p.type === 'tunnel' || p.type === 'road', windy = p.wind > 0 && p.type !== 'room';
  const vol = D.L[0] * D.L[1] * D.L[2], want = cells || DETAIL[scene.detail].cells; const dx = Math.cbrt(vol / want), [nx, ny, nz] = D.L.map(v => Math.max(8, Math.round(v / dx)) + 2), n = nx * ny * nz, sy = nx, sz = nx * ny, g = { nx, ny, nz, dx };
  const T0 = p.air, word = new Uint8Array(n), solidOf = new Uint16Array(n), fx = new Uint16Array(n), TT = new Float32Array(n).fill(T0); const ringMat = new Uint16Array(n);
  const centre = (c) => { const i = c % nx, j = Math.floor(c / nx) % ny, q = Math.floor(c / sz); return [(i - 0.5) * dx, (j - 0.5) * dx, (q - 0.5) * dx]; };
  // things first: we need their numbers for the fastest air
  const placed = set.placed.map(q => { const air = q.T.air ? q.T.air(q.o, q.T) : []; if (q.t.smoke > 0) air.push({ surface: true, smoke: q.t.smoke }); return { ...q, air, start: q.T.start ? q.T.start(q.o) : [] }; });
  let fast = Math.max(0.35, p.wind * 1.55); const H = D.L[1];
  const rise = (dT, h) => 0.75 * Math.sqrt(AIR.g * Math.abs(dT) / (T0 + 273) * h);
  for (const q of placed) { for (const e of q.air) { if (e.speed) fast = Math.max(fast, e.speed * 1.15); if (e.watts) fast = Math.max(fast, Math.min(1.5 * Math.pow(Math.abs(e.watts) / 1000, 0.2) * (Math.abs(e.watts) > 4000 ? 1.5 : 1.15), rise(900, H) + 1)); if (e.hold !== undefined) fast = Math.max(fast, rise(e.hold - T0, Math.max(Math.min(H, 6), q.box.hi[1] - q.box.lo[1])) * 0.9); } for (const e of q.start) fast = Math.max(fast, rise(e.temp - T0, Math.min(H, 1.2 * (q.box.hi[1] - q.box.lo[1]))) * 0.9); if (q.t.heat?.temp !== undefined) fast = Math.max(fast, rise(q.t.heat.temp - T0, Math.min(H, 3)) * 0.8); if (q.t.heat?.watts) fast = Math.max(fast, 0.9 * Math.pow(Math.abs(q.t.heat.watts) / 1000, 0.2)); }
  if (p.openings.length && p.type === 'room') fast = Math.max(fast, rise(p.outside - T0, Math.max(...p.openings.map(o => o.h))) * 1.4); if (p.walls !== 'insulated') fast = Math.max(fast, rise(p.walls - T0, H) * 0.7);
  const uLb = tunnel ? 0.085 : 0.08, dt = uLb * dx / fast, vs = dx / dt, gl = AIR.g * dt * dt / dx, buoy = (T) => gl * (T - T0) / (T + 273.15);
  // materials: each is 16 numbers; some change with time
  const mats = [new Float32Array(MAT)], live = []; const addMat = (v) => { const a = new Float32Array(MAT); for (const [q, x] of Object.entries(v)) a[q] = x; mats.push(a); return mats.length - 1; };
  const solidMat = new Map();
  // ---- outer faces
  const FACE = { left: [0, -1], right: [0, 1], floor: [1, -1], ceiling: [1, 1], back: [2, -1], front: [2, 1] }, st = [1, sy, sz], openMat = {}, ringKind = {};
  const face = (name, kind) => { const [a, s] = FACE[name], nrm = [0, 0, 0]; nrm[a] = s; ringKind[name] = kind; if (kind === 'open') openMat[name] = addMat({ 0: nrm[0], 1: nrm[1], 2: nrm[2], 3: -s * st[a], 4: p.type === 'room' ? p.outside : T0, 6: 3 * buoy(p.type === 'room' ? p.outside : T0), 7: 0.5 + 1 / dx }); else if (kind === 'in') openMat[name] = addMat({ 0: p.wind / vs, 3: -s * st[a], 4: T0 }); else if (kind === 'out') openMat[name] = addMat({ 0: nrm[0], 1: nrm[1], 2: nrm[2], 3: -s * st[a], 4: T0 }); else if (kind === 'wall' && p.walls !== 'insulated') openMat[name] = addMat({ 0: 1, 1: p.walls }); else openMat[name] = 0; };
  if (p.type === 'room') for (const f in FACE) face(f, D.pads[f] ? 'open' : 'wall'); else { face('floor', p.type === 'tunnel' ? 'slip' : 'ground'); face('left', windy ? 'in' : 'open'); face('right', windy ? 'out' : 'open'); for (const f of ['back', 'front', 'ceiling']) face(f, tunnel ? 'slip' : 'open'); }
  const KW = { open: KIND.OPEN, in: KIND.INLET, out: KIND.OUTLET }; const names = [['left', 'right'], ['floor', 'ceiling'], ['back', 'front']];
  for (let z = 0, c = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, c++) { const e = [x === 0 ? 0 : x === nx - 1 ? 1 : -1, y === 0 ? 0 : y === ny - 1 ? 1 : -1, z === 0 ? 0 : z === nz - 1 ? 1 : -1], on = (e[0] >= 0) + (e[1] >= 0) + (e[2] >= 0); if (!on) continue; const a = e.findIndex(v => v >= 0), f = names[a][e[a]], kd = ringKind[f]; if (on === 1 && KW[kd]) { word[c] = KW[kd]; ringMat[c] = openMat[f]; } else { word[c] = KIND.SOLID; ringMat[c] = on === 1 && kd === 'wall' ? openMat[f] : 0; } }
  // ---- real walls with holes, and the strip of outdoors behind them
  const wallT = Math.max(D.wall || 0, 2.02 * dx);
  if (p.type === 'room' && p.openings.length) for (let c = 0; c < n; c++) { if (word[c] !== KIND.FLUID) continue; const q = centre(c); let out = false, inWall = false; for (let a = 0; a < 3; a++) { const b = roomBox.lo[a] - q[a], f = q[a] - roomBox.hi[a], d = Math.max(b, f); if (d > 0) { out = true; if (d < wallT) inWall = true; } } if (!out) continue; let deep = 0; for (let a = 0; a < 3; a++) deep = Math.max(deep, roomBox.lo[a] - q[a], q[a] - roomBox.hi[a]); inWall = deep < wallT; if (inWall && !holes.some(h => q.every((v, a) => v > h.box.lo[a] && v < h.box.hi[a]))) { word[c] = KIND.SOLID; ringMat[c] = p.walls !== 'insulated' ? openMat.floor || 0 : 0; } else TT[c] = p.outside; }
  if (p.type === 'room' && p.openings.length) for (let c = 0; c < n; c++) if ((word[c] & 3) === KIND.OUTLET) TT[c] = p.outside;
  for (const h of holes) { const d = Math.min(h.o.w, h.o.h) / dx; if (d < 4) warnings.push(`The ${h.o.kind} is only ${d.toFixed(1)} cells across. Leave detail on auto for a trustworthy result.`); }
  // ---- things
  const combos = [[]], comboKey = new Map([['', 0]]), withFx = (id, e) => { const list = [...combos[id], e], key = list.map(q => q.id).join(','); if (!comboKey.has(key)) { comboKey.set(key, combos.length); combos.push(list); } return comboKey.get(key); };
  let fxN = 0, still = null; const thick = new Map();
  for (const q of placed) {
    const solid = (c) => { if ((word[c] & 3) === KIND.FLUID) { word[c] = KIND.SOLID; solidOf[c] = q.i; } else if (word[c] === KIND.SOLID && solidOf[c]) solidOf[c] = q.i; };
    for (const r of q.mesh.parts) { if (r.role === 'solid' || r.role === 'ghost') { if (r.messy) fillSolid(q.mesh, r.start, r.count, g, solid); else { fillInside(q.mesh, r.start, r.count, g, solid); if (r.thin < 1.6 * dx) fillSheet(q.mesh, r.start, r.count, g, solid); } } else if (r.role === 'shell') fillSheet(q.mesh, r.start, r.count, g, solid); }
  }
  // the casing cells right behind (blowing) or in front of (drawing) a grille's zone
  const grille = (q, e, z) => {
    const d = dirOf(q.m, e.push), out = e.vent === 'out', axes = [0, 1, 2].filter(a => Math.abs(d[a]) > 0.2).sort((a, b) => Math.abs(d[b]) - Math.abs(d[a]));
    for (const a of axes) { const s = (out ? 1 : -1) * Math.sign(d[a]), step = -s * st[a], got = new Set(); for (const c of z) for (let k = c + step, r = 0; r < 3; r++, k += step) { if (word[k] === KIND.SOLID && solidOf[k] === q.i) { got.add(k); break; } if (word[k] !== KIND.FLUID) break; } if (got.size) { q.vents[e.vent] = { e, cells: [...got], a, s, d, w: Math.abs(d[a]) }; return; } }
  };
  for (const q of placed) { // zones and leaves go in after every solid
    const s3 = q.t.size, zones = new Map();
    for (const r of q.mesh.parts) {
      if (r.role === 'porous') { const thinSheet = r.thin < 1.6 * dx, e = { id: ++fxN, porous: thinSheet ? r.k : r.k * dx / s3 }, seen = new Set(); const put = (c) => { if (word[c] === KIND.FLUID && !seen.has(c)) { seen.add(c); fx[c] = withFx(fx[c], e); } }; if (thinSheet) fillSheet(q.mesh, r.start, r.count, g, put); else fillInside(q.mesh, r.start, r.count, g, put); }
      else if (r.role === 'crack') { const seen = new Set(), put = (c) => { if (word[c] === KIND.FLUID) seen.add(c); }; fillInside(q.mesh, r.start, r.count, g, put); if (!seen.size) fillSheet(q.mesh, r.start, r.count, g, put); const rows = new Set([...seen].map(c => Math.floor(c / nx) % ny)).size, e = { id: ++fxN, porous: 1.5 * (rows * dx / (r.k * s3)) ** 2 / Math.max(1, Math.round(0.08 * s3 / dx)) }; for (const c of seen) fx[c] = withFx(fx[c], e); }
      else if (r.role === 'zone') { let z = zones.get(r.zone); if (!z) zones.set(r.zone, z = new Set()); const put = (c) => { if (word[c] === KIND.FLUID) z.add(c); }; fillInside(q.mesh, r.start, r.count, g, put); if (!z.size) { fillSheet(q.mesh, r.start, r.count, g, put); } if (!z.size) { const b = bounds({ ...q.mesh, parts: [{ ...r, role: 'solid' }] }, []), c = b.lo.map((v, a) => Math.floor((v + b.hi[a]) / 2 / dx) + 1); put(c[0] + sy * c[1] + sz * c[2]); } }
    }
    q.zones = zones; if (windy) for (const z of ['cabin', ...q.start.map(r => r.zone)]) for (const c of zones.get(z) || []) (still ||= new Uint8Array(n))[c] = 1; // the air inside a closed cabin doesn't start out blowing
    for (const s of q.start) for (const c of zones.get(s.zone) || []) TT[c] = s.temp;
    q.vents = {}; for (const e of q.air) { if (e.surface) continue; const z = zones.get(e.zone); if (!z?.size) { warnings.push(`${q.t.label || q.T.label}: too small for this detail setting to blow or heat properly.`); continue; } if (e.vent) { grille(q, e, z); continue; } const E = { id: ++fxN, until: e.until, from: e.from }; if (e.fan) { E.dir = dirOf(q.m, e.push); E.thrust = e.area * s3 * s3 * e.speed ** 2 * dt * dt / dx ** 4 / z.size; } else if (e.push) { E.dir = dirOf(q.m, e.push); E.speed = e.speed; E.relax = 0.12; } if (e.watts) E.heat = e.watts / z.size / (AIR.rho * AIR.cp * dx ** 3); if (e.smoke) E.smoke = e.smoke / z.size / dx ** 3 * 0.02; if (e.hold !== undefined) E.hold = e.hold; if (e.hold !== undefined && e.smoke) { E.holdS = 1; E.smoke = 0; } if (e.push && e.smoke) { E.holdS = 1; E.smoke = 0; } for (const c of z) fx[c] = withFx(fx[c], E); }
  }
  // Casings with a grille that blows and one that draws in: the same air leaves as enters,
  // warmed or cooled on the way. Speed is set so the jet carries its real momentum even
  // when the opening comes out a little too big or small in cells. An opening only two or
  // three cells high still loses push right at the grille, so the jet is measured a hand's
  // width out (plane) and helped along until it carries what the real one does (aim).
  const vents = []; for (const q of placed) {
    const o = q.vents.out, want = q.vents.in; if (!o) continue;
    // a grille must not suck air in through its own back: close that side of the casing
    for (const c of o.cells) for (let a = 0; a < 3; a++) { const k = c - Math.sign(o.d[a]) * st[a]; if (Math.abs(o.d[a]) > 0.05 && word[k] === KIND.FLUID) { word[k] = KIND.SOLID; solidOf[k] = q.i; } }
    // intake cells: the ones behind its grille; on a coarse grid that can be the same cell as the
    // outlet, then any open side of the casing that points away from the jet will do
    const mine = new Set(o.cells), open = (c, a, s) => word[c] === KIND.SOLID && solidOf[c] === q.i && !mine.has(c) && word[c + s * st[a]] === KIND.FLUID; let r = want && { a: want.a, s: want.s, cells: want.cells.filter(c => open(c, want.a, want.s)) };
    if (!r?.cells.length) { const list = []; for (let c = sz; c < n - sz; c++) if (solidOf[c] === q.i) for (let a = 0; a < 3; a++) for (const g of [1, -1]) if (open(c, a, g)) list.push({ c, a, s: g, away: -g * o.d[a] }); const top = Math.max(...list.map(l => l.away), -2), best = list.filter(l => l.away > top - 1e-6), f = best[0]; r = f && { a: f.a, s: f.s, cells: best.filter(l => l.a === f.a && l.s === f.s).map(l => l.c) }; }
    if (!r?.cells.length) { warnings.push(`${q.t.label || q.T.label}: its intake is blocked or too small for this detail setting, so it isn't running.`); continue; }
    // net opening seen by the air: every side of a grille cell that touches air counts
    for (const c of r.cells) { const k = c - r.s * st[r.a]; if (word[k] === KIND.FLUID) { word[k] = KIND.SOLID; solidOf[k] = q.i; } }
    const A = o.e.area * q.t.size ** 2, own = mine, face = Math.max(0.2 * o.cells.length * o.w, o.cells.reduce((sum, c) => { for (let a = 0; a < 3; a++) for (const g of [1, -1]) { const k = c + g * st[a]; if (word[k] === KIND.FLUID && !own.has(k)) sum += g * o.d[a]; } return sum; }, 0)) * dx * dx, v = Math.min(o.e.speed * Math.sqrt(A / face), 0.2 * vs), flow = v * face, dT = o.e.watts ? o.e.watts / (AIR.rho * AIR.cp * flow) : 0, vin = flow / (r.cells.length * dx * dx);
    const put = (g, u) => { const m = addMat({ 3: g.s * st[g.a], 4: T0, 6: g === r ? 1 : 0, 7: 0.1 }); for (const c of g.cells) { word[c] = KIND.INLET; solidOf[c] = 0; ringMat[c] = m; } return { m, u: u.map(x => x / vs) }; }; const into = [0, 0, 0]; into[r.a] = -r.s;
    const mid = [0, 0, 0], lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const c of o.cells) centre(c).forEach((x, a) => { mid[a] += x / o.cells.length; lo[a] = Math.min(lo[a], x); hi[a] = Math.max(hi[a], x); }); const b = [0, 1, 2].reduce((m, a) => (Math.abs(o.d[a]) > Math.abs(o.d[m]) ? a : m), 0), deep = Math.max(0.1, 2.6 * dx), away = deep + 1.2 * dx, plane = [], at = mid.map((x, a) => x + o.d[a] * away / Math.abs(o.d[b])), half = [0, 1, 2].map(a => (a === b ? 0.5 * dx : (hi[a] - lo[a]) / 2 + 0.5 * away + 1.5 * dx)), i0 = at.map((x, a) => Math.max(1, Math.floor((x - half[a]) / dx) + 1)), i1 = at.map((x, a) => Math.min([nx, ny, nz][a] - 2, a === b ? i0[a] : Math.floor((x + half[a]) / dx) + 1));
    for (let z = i0[2]; z <= i1[2]; z++) for (let y = i0[1]; y <= i1[1]; y++) for (let x = i0[0]; x <= i1[0]; x++) { const c = x + sy * y + sz * z; if (word[c] === KIND.FLUID) plane.push(c); }
    let clear = true; for (let t = dx; t <= away + 3 * dx; t += 0.5 * dx) { const [x, y, z] = mid.map((m, a) => Math.floor((m + o.d[a] * t) / dx) + 1); const k = x + sy * y + sz * z; if (word[k] !== KIND.FLUID && word[k] !== KIND.INLET && solidOf[k] !== q.i) clear = false; } // blowing at a wall close by: nothing to measure there
    const E = { id: ++fxN, dir: o.d, thrust: 0, n: 0 }, helped = new Set(); for (const c of o.cells) { const p0 = centre(c); for (let t = 0.75 * dx; t <= deep + 0.5 * dx; t += 0.5 * dx) { const [x, y, z] = p0.map((v, a) => Math.floor((v + o.d[a] * t) / dx) + 1), k = x + sy * y + sz * z; if (x > 0 && y > 0 && z > 0 && x < nx - 1 && y < ny - 1 && z < nz - 1 && word[k] === KIND.FLUID) helped.add(k); } } for (const k of helped) fx[k] = withFx(fx[k], E); E.n = Math.max(1, helped.size);
    vents.push({ id: q.t.id, out: put(o, o.d.map(x => x * v)), in: put(r, into.map(x => x * vin)), dT, flow, speed: v, drawn: r.cells.length, probe: Uint32Array.from([...r.cells.map(c => c + r.s * st[r.a]), ...plane]), d: o.d, b, aim: plane.length && clear ? v * v * face : 0, cellArea: dx * dx, help: 0, push: E, unit: dt * dt / dx ** 4, back: null });
  }
  // heat and smoke from surfaces, spread over the faces that really touch air
  const faces = new Float64Array(placed.length + 1); for (let c = 0; c < n; c++) { if (word[c] !== KIND.FLUID) continue; for (const d of [1, -1, sy, -sy, sz, -sz]) { const s = solidOf[c + d]; if (s) faces[s]++; } }
  for (const q of placed) { const h = q.t.heat, e = q.air.find(a => a.surface), sm = e ? e.smoke / Math.max(1, faces[q.i]) / dx ** 3 * 0.02 * dt * 2 : 0; if (!h && !sm) continue; if (!faces[q.i]) { if (h) warnings.push(`${q.t.label || q.T.label} doesn't touch any air, so its heat goes nowhere.`); continue; } solidMat.set(q.i, h?.temp !== undefined ? addMat({ 0: 1, 1: h.temp, 3: sm }) : addMat({ 0: 2, 2: h ? h.watts * (1 - (h.radiant || 0)) / faces[q.i] * dt * 2 / (AIR.rho * AIR.cp * dx ** 3) : 0, 3: sm })); }
  // air cells that touch a moving road or the tunnel's sides
  const slip = tunnel ? p.wind / vs : 0, ends = windy ? Math.round(nx * 0.07) : 0; const comboMat = new Map(), matOfCombo = (id, near, sp) => { const key = id * 4 + (near ? 2 : 0) + (sp ? 1 : 0); if (!comboMat.has(key)) { const m = addMat({}); comboMat.set(key, m); live.push({ m, list: combos[id], near, sp }); } return comboMat.get(key); };
  // the solver gives a cell one wall speed for everything it touches, so cells that also touch a
  // thing keep still walls, or the moving road would shove the thing along
  const round = C.slice(1).map(q => q[0] + sy * q[1] + sz * q[2]), beside = (c) => round.some(d => solidOf[c + d] > 0);
  const cellsOut = new Uint32Array(n); for (let c = 0; c < n; c++) { const kd = word[c]; if (kd === KIND.SOLID) { cellsOut[c] = cellWord(KIND.SOLID, solidOf[c] ? solidMat.get(solidOf[c]) || 0 : ringMat[c]); continue; } if (kd !== KIND.FLUID) { cellsOut[c] = cellWord(kd, ringMat[c]); continue; } const x = c % nx; let near = false, sp = false; if (windy) { const y = Math.floor(c / nx) % ny, z = Math.floor(c / sz); sp = x > nx - 2 - ends; if (tunnel) near = (y === 1 || y === ny - 2 || z === 1 || z === nz - 2) && !beside(c); } cellsOut[c] = fx[c] || near || sp ? cellWord(KIND.FLUID, matOfCombo(fx[c], near, sp)) : 0; }
  if (mats.length > MAX_MATS) throw new Error('Too many different things in this clip.');
  const walls = markSmooth(nx, ny, nz, cellsOut, { body: windy ? (c) => solidOf[c] > 0 : null });
  const matArr = new Float32Array(mats.length * MAT);
  const air = { // refresh materials for simulated time t (s): fans spin up, flushes end
    at(t) { const up = spinUp(t); for (const { m, list, near, sp } of live) { const a = mats[m]; a.fill(0); if (near) a[12] = slip; if (sp) a[15] = 0.02; for (const e of list) { if ((e.until !== undefined && t > e.until) || (e.from !== undefined && t < e.from)) continue; if (e.dir) { a[0] = e.dir[0]; a[1] = e.dir[1]; a[2] = e.dir[2]; if (e.thrust !== undefined) { a[4] = 2e-4; a[3] = e.thrust * up * up / a[4]; } else { a[3] = Math.min(e.speed * up / vs, 0.2); a[4] = e.relax; } } if (e.porous) a[5] += e.porous; if (e.heat) a[6] += e.heat * dt; if (e.smoke) a[7] += e.smoke * dt; if (e.hold !== undefined) { a[8] = e.hold; a[9] = 0.05; } if (e.holdS) { a[10] = 1; a[11] = 0.05; } } } for (const v of vents) { const a = mats[v.out.m], b = mats[v.in.m], w = v.back || { T: T0, S: 0, p: 0 }, k = up * Math.max(0.5, Math.min(1.5, 1 + 25 * w.p)); for (let c = 0; c < 3; c++) { a[c] = v.out.u[c] * up; b[c] = v.in.u[c] * k; } a[4] = T0 + (w.T - T0) * k / up + v.dT; a[5] = w.S * k / up; } mats.forEach((a, i) => matArr.set(a, i * MAT)); return matArr; }, vents,
    get changes() { return live.some(l => l.list.some(e => e.until !== undefined || e.from !== undefined)); }, list: live,
  };
  for (const v of vents) v.push.mats = live.filter(l => l.list.findLast(e => e.dir) === v.push).map(l => l.m); // where its jet is helped along
  air.at(0);
  // ---- measuring
  const M = scene.measure, probes = [];
  const ball = (c, r) => { const l = []; const R = Math.max(r, 1.01 * dx), a = c.map(v => Math.floor((v - R) / dx)), b = c.map(v => Math.ceil((v + R) / dx) + 1); for (let z = Math.max(1, a[2]); z <= Math.min(nz - 2, b[2]); z++) for (let y = Math.max(1, a[1]); y <= Math.min(ny - 2, b[1]); y++) for (let x = Math.max(1, a[0]); x <= Math.min(nx - 2, b[0]); x++) if (word[x + sy * y + sz * z] === KIND.FLUID && Math.hypot((x - 0.5) * dx - c[0], (y - 0.5) * dx - c[1], (z - 0.5) * dx - c[2]) <= R) l.push(x + sy * y + sz * z); return l; };
  const indoors = () => { const l = []; for (let c = 0; c < n; c++) if (word[c] === KIND.FLUID) { const q = centre(c); if (q.every((v, a) => v > roomBox.lo[a] && v < roomBox.hi[a])) l.push(c); } const k2 = Math.ceil(l.length / 60000); return k2 > 1 ? l.filter((_, i) => i % k2 === 0) : l; };
  if (mark) { if (M.at && !spot(M.at)) warnings.push(`Nothing called "${M.at}" to measure at on side "${side.label}".`); const l = ball(mark, M.radius); if (!l.length) warnings.push('The spot to measure is inside something solid.'); probes.push({ key: 'main', list: l }); }
  if (M.what === 'roomtemp') probes.push({ key: 'main', list: indoors() });
  if (M.what === 'escaped') { const q = placed.find(r => r.t.id === M.at) || placed.find(r => r.air.some(e => e.smoke)); const l = []; if (q) { const b = q.box; for (let c = 0; c < n; c++) if (word[c] === KIND.FLUID && centre(c).every((v, a) => v > b.lo[a] - dx && v < (a === 1 ? Math.min(b.hi[1], b.lo[1] + 0.47 * q.t.size) : b.hi[a]) + dx)) l.push(c); } probes.push({ key: 'inside', list: l }); }
  const grid = { nx, ny, nz, dx, cells: cellsOut, mats: matArr, T0, T: TT.some(v => v !== T0) ? TT : null, S: null, u0: windy ? [p.wind, 0, 0] : null, still, nrm: walls.nrm };
  const force = ['drag', 'dragrel', 'dragcoef', 'lift'].includes(M.what); let bodies = [];
  if (force) { const list = (M.at && placed.some(q => q.t.id === M.at) ? placed.filter(q => q.t.id === M.at) : placed), map = new Uint16Array(placed.length + 1); list.forEach(q => { map[q.i] = 1; }); bodies = list; const of = new Uint16Array(n); for (let c = 0; c < n; c++) of[c] = map[solidOf[c]]; const r = buildForceList(nx, ny, nz, cellsOut, of, 1); grid.forceList = r.list; grid.bodies = r.bodies; const seen = new Set(); for (let c = 0; c < n; c++) if (of[c]) seen.add(Math.floor(c / nx)); grid.front = seen.size * dx * dx; grid.blockage = grid.front / (D.L[1] * D.L[2]); const size = Math.sqrt(grid.front) / dx; if (size < 14) warnings.push(`The shape is only about ${size.toFixed(0)} cells across; leave detail on auto for a drag number to trust.`); if (grid.blockage > 0.1) warnings.push('The shape fills a lot of the tunnel, which pushes drag up.'); }
  const temps = [T0]; for (const q of placed) { if (q.t.heat?.temp !== undefined) temps.push(q.t.heat.temp); for (const e of q.air) if (e.hold !== undefined) temps.push(e.hold); for (const s of q.start) temps.push(s.temp); } if (p.walls !== 'insulated') temps.push(p.walls); if (p.openings.length) temps.push(p.outside); const cools = placed.some(q => q.air.some(e => e.watts < 0)), heats = placed.some(q => q.air.some(e => e.watts > 0) || q.t.heat?.watts > 0);
  const opts = { uChar: fast, uLb, dt, tMin: Math.min(...temps) - (cools ? 45 : 2), tMax: Math.max(...temps) + (heats ? 1200 : 2), cs: 0.16 };
  return { side, set, grid, opts, surfaces, ball, dims: D.L, dx, off: D.off, solidOf, air, probes, warnings, bodies, mark, roomBox, vs, tunnel, windy, placed: placed.map(q => ({ id: q.t.id, what: q.t.what, box: q.box, label: q.t.label || q.T.label })), holes, wallT, fluidCells: cellsOut.reduce((a, w) => a + ((w >>> 18) & 3 ? 0 : 1), 0) };
}
// Walls drawn as flat boxes around the holes; frame.js/render.js hide the ones nearest the camera.
function wallMeshes(p, D, holes) {
  const [W, H, Z] = p.size, t = D.wall || 0.1, o = D.off, out = [];
  for (const [name, a, s] of [['left', 0, -1], ['right', 0, 1], ['back', 2, -1], ['front', 2, 1]]) {
    const b = new Builder(); b.color(p.wallColor); const len = a === 0 ? Z : W, hs = holes.filter(h => h.o.wall === name).map(h => ({ x0: Math.max(0, h.o.at - h.o.w / 2), x1: Math.min(len, h.o.at + h.o.w / 2), y0: h.o.y, y1: Math.min(H, h.o.y + h.o.h), o: h.o }));
    const put = (x0, x1, y0, y1, c) => { if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4) return; if (c) b.color(c); else b.color(p.wallColor); const m = (x0 + x1) / 2, q = s < 0 ? -t / 2 : (a === 0 ? W : Z) + t / 2; a === 0 ? b.boxC(o[0] + q, (y0 + y1) / 2, o[2] + m, t, y1 - y0, x1 - x0) : b.boxC(o[0] + m, (y0 + y1) / 2, o[2] + q, x1 - x0, y1 - y0, t); };
    const xs = [...new Set([0, len, ...hs.flatMap(h => [h.x0, h.x1])])].sort((u, v) => u - v); for (let i = 0; i < xs.length - 1; i++) { const m = (xs[i] + xs[i + 1]) / 2, col = hs.filter(h => m > h.x0 && m < h.x1).sort((u, v) => u.y0 - v.y0); let y = 0; for (const h of col) { put(xs[i], xs[i + 1], y, h.y0); y = Math.max(y, h.y1); } put(xs[i], xs[i + 1], y, H); }
    for (const h of hs) { if (h.o.kind === 'hole') continue; const f = 0.045, g = '#e6e2d8'; const q = s < 0 ? -t / 2 : (a === 0 ? W : Z) + t / 2, bar = (x0, x1, y0, y1) => { b.color(g); const m = (x0 + x1) / 2; a === 0 ? b.boxC(o[0] + q, (y0 + y1) / 2, o[2] + m, t * 1.3, y1 - y0, x1 - x0) : b.boxC(o[0] + m, (y0 + y1) / 2, o[2] + q, x1 - x0, y1 - y0, t * 1.3); }; bar(h.x0 - f, h.x0, h.y0, h.y1 + f); bar(h.x1, h.x1 + f, h.y0, h.y1 + f); bar(h.x0 - f, h.x1 + f, h.y1, h.y1 + f); if (h.o.kind === 'window') bar(h.x0 - f, h.x1 + f, h.y0 - f, h.y0); }
    const nrm = [0, 0, 0]; nrm[a] = s; const mesh = b.done(), pat = WALL_CODE[p.wallStyle]; if (pat) { const base = hex(p.wallColor); for (let v = 0; v < mesh.col.length; v += 4) if (base.every((q, i) => q === mesh.col[v + i])) mesh.col[v + 3] |= pat << 4; } out.push({ mesh, kind: 'wall', out: nrm });
  }
  return out;
}

// One size of air for every side, so the pictures and the cells match.
export function sharedDomain(scene, models) {
  const ds = scene.sides.map((_, k) => domainOf(sideOf(scene, k), models)); if (scene.place.type === 'room') return null; // rooms keep their own pads
  const lo = [0, 1, 2].map(a => Math.max(...ds.map(d => d.off[a]))), hi = [0, 1, 2].map(a => Math.max(...ds.map(d => d.L[a] - d.off[a]))); return { L: lo.map((v, a) => v + hi[a]), off: lo };
}
