// Putting things where they make sense without anyone typing numbers: a free place for something
// new, things with a back against the wall, a room that grows with its furniture, a fan that
// points at someone. All of it changes only the plain clip data; the air sees it like any move.

import { layOut, sideOf } from './scene.js';
import { THINGS, buildThing } from './things.js';
import { mountOf } from './library.js';

const round = (v) => +v.toFixed(3), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), turned = (d) => ((d % 360) + 360) % 360;
// Things with a back: how far it stays off the wall, and how high the thing hangs (H: ceiling height; leave out: on the floor)
export const BACKED = { windowac: { gap: 0.05, y: (H) => clamp(1.3, 0.2, H - 0.6) }, minisplit: { gap: 0.05, y: (H) => Math.max(0.5, H - 0.55) }, radiator: { gap: 0.09 }, radcover: { gap: 0.05 }, fireplace: { gap: 0.1 }, tv: { gap: 0.12 }, bookshelf: { gap: 0.05 }, fridge: { gap: 0.18 }, stove: { gap: 0.06 }, piano: { gap: 0.08 }, desk: { gap: 0.08 }, couch: { gap: 0.1 }, toilet: { gap: 0.06 } };
const HANGS = new Set(['windowac', 'minisplit']); // these make no sense anywhere but on a wall
// the same for a thing from the library that belongs on a wall
function backOf(what) { if (BACKED[what]) return BACKED[what]; const m = mountOf(what); return m?.at === 'wall' ? { gap: 0.01, y: (H) => clamp(m.y, 0, Math.max(0, H - m.tall - 0.02)) } : null; }
export const meshBox = (what, opts, models) => { const m = what.startsWith('model:') ? models?.[what.slice(6)] : buildThing(what, opts || {}).mesh; if (!m) return { lo: [-0.5, 0, -0.5], hi: [0.5, 1, 0.5] }; return m.box || { lo: [-m.size[0] / 2, 0, -m.size[2] / 2], hi: [m.size[0] / 2, m.size[1], m.size[2] / 2] }; };
// floor space of a thing seen from above, after turning: [x0, z0, x1, z1] around its own middle
function ground(box, turn, size) { const a = turn * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), X = [], Z = []; for (const x of [box.lo[0], box.hi[0]]) for (const z of [box.lo[2], box.hi[2]]) { X.push((c * x + s * z) * size); Z.push((-s * x + c * z) * size); } return [Math.min(...X), Math.min(...Z), Math.max(...X), Math.max(...Z)]; }

// the same to the millimetre, from its real shape: a turned thing takes less room than a turned box around it
function reach(t, models) {
  const mesh = t.what.startsWith('model:') ? models?.[t.what.slice(6)] : buildThing(t.what, t.opts || {}).mesh; if (!mesh?.idx) return ground(meshBox(t.what, t.opts, models), t.turn || 0, t.size); const a = (t.turn || 0) * Math.PI / 180, c = Math.cos(a) * t.size, s = Math.sin(a) * t.size, out = [1e9, 1e9, -1e9, -1e9];
  for (const p of mesh.parts) if (p.role !== 'zone' && p.role !== 'look') for (let i = p.start; i < p.start + p.count; i++) { const v = mesh.idx[i] * 3, x = c * mesh.pos[v] + s * mesh.pos[v + 2], z = c * mesh.pos[v + 2] - s * mesh.pos[v]; if (x < out[0]) out[0] = x; if (x > out[2]) out[2] = x; if (z < out[1]) out[1] = z; if (z > out[3]) out[3] = z; }
  return out[0] < out[2] ? out : ground(meshBox(t.what, t.opts, models), t.turn || 0, t.size);
}

const allOf = (s) => [...s.things, ...s.sides.flatMap(q => q.add)];
// where the things of a clip stand, in room metres: id -> { lo, hi } for every version that shows them
export function boxes(scene, models) { return scene.sides.map((_, k) => { const set = layOut(scene, k, { models }), out = new Map(); for (const q of set.placed) out.set(q.t.id, { lo: q.box.lo.map((v, a) => v - set.D.off[a]), hi: q.box.hi.map((v, a) => v - set.D.off[a]), t: q.t }); return out; }); }

// A place for something new: at the wall for things with a back, else the free spot nearest to the middle of the room.
export function freeSpot(scene, what, models = {}, opts = {}, size = 1, side = -1) {
  const p = scene.place, box = meshBox(what, opts, models), B = backOf(what), all = boxes(scene, models), list = (side >= 0 ? [all[side]] : all).flatMap(m => [...m.values()]), room = p.type === 'room', mid = room ? [p.size[0] / 2, p.size[2] / 2] : [0, 0], hang = THINGS[what]?.hang;
  const flat = list.filter(q => !THINGS[q.t.what]?.hang && !hang && q.hi[1] - q.lo[1] > 0.02), clear = (at, g, y0, y1, air = 0.12) => !flat.some(q => at[0] + g[0] < q.hi[0] + air && at[0] + g[2] > q.lo[0] - air && at[1] + g[1] < q.hi[2] + air && at[1] + g[3] > q.lo[2] - air && y0 < q.hi[1] + 0.05 && y1 > q.lo[1] - 0.05), fits = (at, g) => !room || (at[0] + g[0] >= 0 && at[0] + g[2] <= p.size[0] && at[1] + g[1] >= 0 && at[1] + g[3] <= p.size[2]);
  if (B && room) { const y = B.y ? round(B.y(p.size[1])) : null, y0 = y ?? 0, y1 = y0 + (box.hi[1] - box.lo[1]) * size; let spare = null; for (const [wall, turn] of [['back', 0], ['left', 90], ['right', 270]]) { const g = ground(box, turn, size), len = wall === 'back' ? p.size[0] : p.size[2], a = wall === 'back' ? 0 : 1, deep = wall === 'back' ? B.gap - g[1] : wall === 'left' ? B.gap - g[0] : p.size[0] - B.gap - g[2]; for (let i = 0; i <= 24; i++) { const along = len / 2 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * len / 26, at = a === 0 ? [along, deep] : [deep, along]; if (!fits(at, g)) continue; spare ||= { at, turn }; const hole = p.openings.some(o => o.wall === wall && Math.abs(o.at - along) < o.w / 2 + (g[a + 2] - g[a]) / 2 && o.y < y1 && o.y + o.h > y0); if (!hole && clear(at, g, y0, y1, 0.05)) return { at: at.map(round), turn, ...(y === null ? {} : { y }) }; } } if (spare) return { at: spare.at.map(round), turn: spare.turn, ...(y === null ? {} : { y }) }; }
  const g = ground(box, 0, size), tall = (box.hi[1] - box.lo[1]) * size, lamp = room && mountOf(what)?.at === 'ceiling', y0 = lamp ? round(Math.max(0, p.size[1] - tall)) : 0, y1 = y0 + tall, up = lamp ? { y: y0 } : {}, step = room ? Math.min(p.size[0], p.size[2]) / 12 : Math.max(g[2] - g[0], g[3] - g[1]) / 3; for (let r = 0; r < 14; r++) for (let i = 0; i < Math.max(1, 8 * r); i++) { const a = 2 * Math.PI * i / Math.max(1, 8 * r) + 0.3 * r, at = [mid[0] + r * step * Math.cos(a), mid[1] + r * step * Math.sin(a) * 0.9]; if (fits(at, g) && clear(at, g, y0, y1)) return { at: at.map(round), ...up }; }
  return { at: mid.map(round), ...up };
}

// While it is dragged through a room: a thing stops at the walls instead of going halfway through them. Not where
// there is a window or a door (a fan belongs right in it), and not when it is longer than the room anyway.
export function keepIn(t, at, place, models = {}) {
  if (place.type !== 'room' || t.on || t.tip || t.roll || THINGS[t.what]?.hang) return at; const g = reach(t, models), [W, , D] = place.size, hole = (wall, v) => (place.openings || []).some(o => o.wall === wall && Math.abs(o.at - v) < o.w / 2);
  const one = (v, lo, hi, L, a, b, along) => { const min = hole(a, along) ? 0 : -lo, max = L - (hole(b, along) ? 0 : hi); return round(min > max ? clamp(v, 0, L) : clamp(v, min, max)); }; return [one(at[0], g[0], g[2], W, 'left', 'right', at[1]), one(at[1], g[1], g[3], D, 'back', 'front', at[0])];
}
// While it is dragged: a thing with a back turns it to the wall it comes close to. Returns what to change on top of the new place, or null.
export function toWall(t, at, place, models = {}) {
  const B = backOf(t.what); if (!B || place.type !== 'room' || t.on) return null; const box = meshBox(t.what, t.opts, models), back = -box.lo[2] * t.size + B.gap, reach = back + (HANGS.has(t.what) ? 0.75 : 0.22), [W, , D] = place.size, near = [['back', at[1], 0], ['front', D - at[1], 180], ['left', at[0], 90], ['right', W - at[0], 270]].sort((a, b) => a[1] - b[1])[0]; if (near[1] > reach) return null;
  const g = ground(box, near[2], t.size), keep = (v, a) => { const lo = -g[a], hi = (a ? D : W) - g[a + 2]; return round(lo > hi ? (lo + hi) / 2 : clamp(v, lo, hi)); }; return { turn: near[2], at: near[0] === 'back' ? [keep(at[0], 0), round(back)] : near[0] === 'front' ? [keep(at[0], 0), round(D - back)] : near[0] === 'left' ? [round(back), keep(at[1], 1)] : [round(W - back), keep(at[1], 1)] };
}

// Another size of room. What stood against the far walls or hung near the ceiling stays there, openings and the
// measuring point stay inside, and nothing ends up in the wall. s is changed in place; a: 0 width, 1 height, 2 length.
export function resizeRoom(s, a, size, models = {}) {
  const was = s.place.size[a], by = size - was; if (!by || s.place.type !== 'room') return; const B = boxes(s, models), near = 0.5, c = a === 2 ? 1 : 0;
  const far = (id) => { for (const m of B) { const q = m.get(id); if (q) return a === 1 ? q.hi[1] > was - near && q.lo[1] > 0.4 * was : was - q.hi[a] < near && q.lo[a] > 0.25 * was; } return false; }, boxOf = (id, k) => (k === undefined ? B.find(m => m.get(id))?.get(id) : B[k].get(id) || B.find(m => m.get(id))?.get(id));
  const find = (id) => s.things.find(r => r.id === id) || s.sides.flatMap(z => z.add).find(r => r.id === id), lead = (t) => { let q = t; for (let i = 0; q?.on && find(q.on) && i < 5; i++) q = find(q.on); return q || t; };
  const step = (t, k) => { // how far a thing and everyone sitting on it have to go, together
    const L = lead(t), lo = [], hi = []; for (const r of allOf(s)) if (lead(r).id === L.id) { const b = boxOf(r.id, k); if (b) { lo.push(b.lo[a]); hi.push(b.hi[a]); } } if (!lo.length) return 0; const u = Math.min(...lo), v = Math.max(...hi); if (far(L.id)) return Math.max(by, Math.min(0, -u)); return v - u > size ? size / 2 - (u + v) / 2 : v > size ? Math.max(size - v, Math.min(0, -u)) : 0;
  };
  const shift = (q, id, k, base) => { // q: the thing, or what one version changes about it
    const box = boxOf(id, k); if (!box) return;
    if (a === 1) { if (q.y !== undefined && q.y !== null) { const tall = box.hi[1] - box.lo[1], own = box.lo[1] - q.y; q.y = round(Math.max(0, Math.min(q.y + (far(lead(base).id) ? by : 0), size - tall - own))); } return; }
    if (q.at) { q.at = [...q.at]; q.at[c] = round(q.at[c] + step(base, k)); }
  };
  const before = s.things.map(t => ({ ...t, at: [...t.at] })); s.things.forEach((t, i) => shift(t, t.id, undefined, before[i])); s.sides.forEach((z, k) => { for (const [id, q] of Object.entries(z.change)) { if (id === 'place') continue; const t = before.find(r => r.id === id); if (t && (q.at || q.y !== undefined)) shift(q, id, k, { ...t, ...q }); } for (const t of z.add) shift(t, t.id, k, { ...t, at: [...t.at] }); });
  const open = (list) => { for (const o of list || []) { const along = o.wall === 'left' || o.wall === 'right' ? 2 : 0; if (a === along) { o.w = Math.min(o.w, size); o.at = round(clamp(o.at, o.w / 2, size - o.w / 2)); } if (o.wall === 'ceiling') { if (a === 2) { o.h = Math.min(o.h, size); o.y = round(clamp(o.y, o.h / 2, size - o.h / 2)); } } else if (a === 1) { o.h = Math.min(o.h, size); o.y = round(clamp(o.y, 0, size - o.h)); } } };
  open(s.place.openings); s.sides.forEach(z => { open(z.change.place?.openings); if (z.change.place?.size) z.change.place.size[a] = size; }); if (Array.isArray(s.measure.at)) s.measure.at[a] = round(clamp(s.measure.at[a], 0.05, size - 0.05)); if (s.show.slice && s.show.slice.at !== null && { x: 0, y: 1, z: 2 }[s.show.slice.axis] === a) s.show.slice.at = round(clamp(s.show.slice.at, 0, size)); s.place.size[a] = size;
}

// ---------- outdoors, in the wind ----------
// How long the wind takes to get past what stands in it, in seconds. Null without wind.
export function passing(scene, models = {}) {
  if (scene.place.type === 'room') return null; let t = 0; boxes(scene, models).forEach((m, k) => { const w = sideOf(scene, k).place.wind, L = [...m.values()]; if (!(w > 0) || !L.length) return; const [h, d] = [1, 2].map(a => Math.max(...L.map(q => q.hi[a])) - Math.min(...L.map(q => q.lo[a]))); t = Math.max(t, Math.sqrt(h * d) / w); }); return t || null;
}
// The air should go past it some 25 times in a clip. Far fewer and hardly anything moves, far more and it is a blur:
// then this is the time to show instead, else null.
export function windTime(scene, models = {}) { const p = passing(scene, models), n = p && scene.time.run / p; return !p || (n > 4 && n < 200) ? null : clamp(+(25 * p).toPrecision(2), 0.0005, 900); }
// Outdoors only a piece of the yard has air in it. Everything belongs in there, with some room around it:
// the size it has to be, or null when it is fine as it is.
export function yardFor(scene, models = {}) {
  const p = scene.place; if (p.type === 'room' || !p.size) return null; const L = boxes(scene, models).flatMap(m => [...m.values()]); if (!L.length) return null;
  const far = [0, 1, 2].map(a => (a === 1 ? Math.max(...L.map(q => q.hi[1])) : 2 * Math.max(...L.map(q => Math.max(q.hi[a], -q.lo[a]))))), long = Math.max(...far); if (far.every((v, a) => v <= 0.93 * p.size[a])) return null; return far.map((v, a) => Math.max(p.size[a], Math.ceil(2 * (v + [0.6, 0.45, 0.5][a] * long)) / 2));
}

// What sticks out of the room: [{ id, over: metres past the wall, big: wider than the whole room }]
export function outside(scene, models = {}) {
  const p = scene.place; if (p.type !== 'room') return []; const out = new Map(); for (const m of boxes(scene, models)) for (const [id, q] of m) { if (THINGS[q.t.what]?.hang) continue; let over = 0, big = false; for (const a of [0, 1, 2]) { over = Math.max(over, a === 1 ? 0 : -q.lo[a], q.hi[a] - p.size[a]); if (q.hi[a] - q.lo[a] > p.size[a] + 0.02) big = true; } if (over > 0.12) out.set(id, { id, over, big, size: q.hi.map((v, a) => v - q.lo[a]) }); } return [...out.values()];
}
// Move a thing back inside, with its riders. Returns the new place for its middle.
export function pullIn(box, at, size) { return [0, 1].map(c => { const a = c ? 2 : 0, lo = box.lo[a] - at[c], hi = box.hi[a] - at[c], min = 0.02 - lo, max = size[a] - 0.02 - hi; return round(min > max ? size[a] / 2 - (lo + hi) / 2 : clamp(at[c], min, max)); }); }

// ---------- pointing a fan ----------
// Which way something blows, in its own directions, and from where (heights in metres); null when it doesn't blow
export function blows(t) { const T = THINGS[t.what]; const e = T?.air?.(t.opts || {}, T)?.find(q => q.push && q.speed && q.vent !== 'in' && !q.until); if (!e || T.hang || Math.abs(e.push[1]) > 0.95) return null; return { push: e.push, speed: e.speed, tilts: T.opts?.tilt !== undefined, high: t.what === 'pedfan' ? t.opts?.height ?? 1.2 : t.what === 'deskfan' ? 0.31 : t.what === 'boxfan' ? 0.32 : null }; }
// Turn (and tilt, when it can) so that it blows at a point. base: height its foot stands on
export function aimAt(t, point, base = 0) {
  const b = blows(t); if (!b) return {}; const dx = point[0] - t.at[0], dz = point[2] - t.at[1], out = { turn: Math.round(turned(Math.atan2(dx, dz) * 180 / Math.PI - Math.atan2(b.push[0], b.push[2] || 1e-9) * 180 / Math.PI)) }; if (b.high === null) return out;
  const up = Math.round(Math.atan2(point[1] - base - b.high * t.size, Math.max(0.2, Math.hypot(dx, dz))) * 180 / Math.PI); if (b.tilts) out.opts = { tilt: clamp(Math.round(up / 5) * 5, -40, 60) }; else if (t.what === 'boxfan') out.tip = -clamp(Math.round(up / 5) * 5, 0, 40); return out;
}
// the first version that shows a thing, with the thing as it is there
export const shownAs = (scene, id) => { for (let k = 0; k < scene.sides.length; k++) { const t = sideOf(scene, k).things.find(q => q.id === id); if (t) return { k, t }; } return null; };
