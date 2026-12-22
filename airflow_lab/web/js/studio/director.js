// Runs a clip: builds every side, moves the air in step with the video, reads the
// numbers, and draws frames. The app's preview, the video export and the test rig
// all go through here, so what you preview is what gets saved.
//
// The card is never kept waiting: while one frame is being put together, the air and the
// pictures of the next ones are already ordered. Answers come back as promises and are used
// strictly in order, so the result doesn't depend on how fast any of it goes.

import { Flow, AIR, MAT } from './flow.js';
import { buildSide, layOut, sharedDomain, DETAIL, FLOORS, OPACITY, pointOf } from './scene.js';
import { Stage, frameCamera, fitFor, stopsOf } from './render.js';
import { compose, layout, themeOf, showValue, SAY, toUnit, ease } from './frame.js';
import { bare, dressOf, SHAPES } from './looks.js';
import { rgbOf } from './extras.js';
import { THINGS, plainName } from './things.js';

// The set as the solver has it: every solid cell of a thing as a block, leaves green,
// heated air orange, cooled air blue, fans white. For checking a set before a long run.
export function blockSurfaces(b) {
  const { nx, ny, nz, dx, cells, mats } = b.grid, sz = nx * ny, P = [], N = [], C = [], I = [], own = new Uint8Array(nx * ny * nz), pal = [[79, 125, 190], [214, 108, 78], [226, 176, 74], [106, 168, 110], [150, 112, 190], [196, 120, 150], [98, 170, 180], [170, 160, 140]]; const kinds = [[110, 205, 110], [255, 140, 40], [70, 150, 255], [240, 240, 250]];
  for (let c = 0; c < own.length; c++) { if (b.solidOf[c]) { own[c] = 1 + ((b.solidOf[c] - 1) % pal.length); continue; } if ((cells[c] >>> 18) & 3) continue; const m = ((cells[c] >>> 21) & 1023) * MAT; if (!m) continue; const a = mats; own[c] = a[m + 5] > 0 ? 101 : a[m + 6] > 0 || (a[m + 9] > 0 && a[m + 8] > b.side.place.air + 1) ? 102 : a[m + 6] < 0 || (a[m + 9] > 0 && a[m + 8] < b.side.place.air - 1) ? 103 : a[m + 4] > 0 ? 104 : 0; }
  const D = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]; for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const o = own[i + nx * j + sz * k]; if (!o) continue; const q = o > 100 ? kinds[o - 101] : pal[o - 1], x = (i - 0.5) * dx, y = (j - 0.5) * dx, z = (k - 0.5) * dx, h = 0.48 * dx; for (const d of D) { const m = own[i + d[0] + nx * (j + d[1]) + sz * (k + d[2])]; if (m && (m > 100) === (o > 100)) continue; const n = P.length / 3, u = [d[1], d[2], d[0]], w = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]]; for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(x + h * (d[0] + s * u[0] + t * w[0]), y + h * (d[1] + s * u[1] + t * w[1]), z + h * (d[2] + s * u[2] + t * w[2])); N.push(...d); C.push(...q, o > 101 ? 3 : 0); } I.push(n, n + 1, n + 2, n, n + 2, n + 3); } }
  const mesh = { pos: new Float32Array(P), nrm: new Float32Array(N), col: new Uint8Array(C), idx: new Uint32Array(I), parts: [{ start: 0, count: I.length, role: 'solid', thin: Infinity }] }; return I.length ? [{ mesh, kind: 'thing' }] : [];
}

const FORCE = new Set(['drag', 'dragrel', 'dragcoef', 'lift']);
const spanText = (t) => (t >= 90 ? `${Math.round(t / 60)} min` : t >= 1.95 ? `${Math.round(t)} s` : `${t.toFixed(1)} s`);
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// how many particles suit a clip when nobody asked for a number: many in a whole room, few where they would hide the smoke
export const autoParticles = ({ show: w, sides }) => (w.look !== 'whole' ? 620 : w.what === 'smoke' ? 900 : Math.round(52 / Math.sqrt(sides.length)) * 100);
const AHEAD = 2, quiet = (p) => { p?.catch?.(() => {}); return p; }; // frames ordered ahead; a promise that may be dropped when a run is stopped

// Seconds of hidden run-in before a wind clip starts, so the wake is there from frame one.
function warmUp(scene, b) { if (scene.time.warm !== null) return scene.time.warm; return b.windy ? 1.5 * b.dims[0] / scene.place.wind : 0; }

// The thin lines on the floor are a ruler: 5 feet or a meter apart, closer around something small, wider around something huge
const lineStep = (long, units) => { const l = units === 'us' ? [0.00254, 0.0254, 0.3048, 1.524, 15.24, 152.4] : [0.001, 0.01, 0.1, 1, 10, 100], d = units === 'us' ? 3 : 3; return long > 30 * l[d] ? l.find(v => long <= 30 * v) || l.at(-1) : long < 1.2 * l[d] ? l.findLast(v => long >= 1.2 * v) || l[0] : l[d]; };

export class Director {
  // env: { makeCanvas(w, h), toDrawable(pixels, w, h) }; FlowType lets tests swap in the CPU twin
  constructor(gpu, renderer, env, { FlowType = Flow, models = {} } = {}) { this.gpu = gpu; this.R = renderer; this.env = env; this.FlowType = FlowType; this.models = models; this.sides = []; this.rewind(); }

  // scene must come from checkScene. opts: { format, fps, cells, scale (1 = full size), handle, sim (false: just the set) }
  async load(scene, { format = 'vertical', fps = 30, cells = null, scale = 1, handle = '', sim = true, safe = false, blocks = false, tune = sim, onTune = null } = {}) {
    const sh0 = scene.show; this.unload(); this.scene = scene; this.fps = fps; this.handle = handle; this.safe = safe; this.scale = scale; this.format = format;
    const shared = sharedDomain(scene, this.models), want = Math.min(cells || DETAIL[scene.detail].cells, this.gpu.maxCells * 0.96), ready = this.built?.want === want ? this.built.sides : null; this.built = null; this.want = want;
    for (let k = 0; k < scene.sides.length; k++) {
      const b = ready?.[k] || buildSide(scene, k, { models: this.models, cells: want, ...(shared || {}) }); const s = { b, value: null, sum: 0, n: 0, hist: [], warm: warmUp(scene, b) };
      if (sim) { s.flow = new this.FlowType(this.gpu, b.grid, b.opts, b.air); this.gauge(s); }
      s.stage = new Stage(this.gpu, blocks ? [...b.surfaces.filter(q => q.kind !== 'thing'), ...blockSurfaces(b)] : b.surfaces, b.dims, b.dx); this.sides.push(s); await new Promise(r => setTimeout(r));
    }
    this.look(); if (!sh0.range && sim && tune) { onTune?.(); await this.tune(shared); const r = Director.tuned.get(this.tuneKey()); if (r) this.range = r; } this.frames = Math.round(scene.time.clip * fps); this.hold = Math.round(scene.time.hold * fps); this.count(); this.rewind(); return this.sides.flatMap((s, i) => s.b.warnings.map(w => (this.sides.length > 1 ? `${scene.sides[i].label || 'Side ' + 'ABCD'[i]}: ${w}` : w)));
  }
  // an opening and a closing card make the video longer, not the run; the app's live picture leaves them out
  count() { const q = (c) => (c && this.cards !== false && !this.live ? Math.round(c.for * this.fps) : 0); this.lead = q(this.scene.intro); this.after = q(this.scene.ending); this.total = this.lead + this.frames + this.hold + this.after; }
  unload() { for (const s of this.sides) { s.draw?.destroy(); s.stage?.destroy(); s.flow?.destroy(); } this.sides = []; }
  // let what is on its way to the card finish, then let go of everything
  async close() { this.halt = true; await this.tail.catch(() => {}); this.unload(); this.halt = false; this.rewind(); }
  rewind() { this.jobs = new Map(); this.tail = Promise.resolve(); this.made = this.k = -1; this.t = 0; for (const s of this.sides) { s.value = null; s.sum = s.n = 0; s.hist = []; } }

  // what to show, from the scene's settings or worked out from the set
  look() { this.aim(); this.dress(); }
  // the camera, the part of the room it has to fit, and where the pictures go on the screen
  aim() {
    const sc = this.scene, sh = sc.show, b0 = this.sides[0].b, room = sc.place.type === 'room', axis = this.axis = { x: 0, y: 1, z: 2 }[sh.slice ? sh.slice.axis : 'z'], main = b0.bodies[0] || null;
    const mid = (b) => { if (sh.slice && sh.slice.at !== null) return sh.slice.at + b.off[axis]; const m = b.mark || (main ? b.placed.find(p => p.id === main.t.id)?.box : null); if (Array.isArray(m)) return m[axis]; if (m) return (m.lo[axis] + m.hi[axis]) / 2; return (b.roomBox.lo[axis] + b.roomBox.hi[axis]) / 2; };
    const flat = sh.look === 'flat', sheet = sh.look !== 'whole', top = sheet && axis === 1, side = sheet && axis === 0; const cam = this.cam = { az: sh.camera.az ?? (top ? 0 : side ? (flat ? 90 : 62) : flat ? 0 : room ? -20 : -24), el: sh.camera.el ?? (top ? (flat ? 90 : 62) : flat ? 0 : room ? 17 : 14), lens: flat && sh.camera.lens === 'normal' ? 'flat' : sh.camera.lens, zoom: sh.camera.zoom };
    // what the camera has to fit: the room, or the things plus some air around them
    const fitBox = (b) => { if (room) return { lo: b.roomBox.lo.map((v, a) => v - (b.holes.length ? 0.12 : 0)), hi: b.roomBox.hi }; const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const s of this.sides) for (const p of s.b.placed) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p.box.lo[a]); hi[a] = Math.max(hi[a], p.box.hi[a]); } if (lo[0] > hi[0]) return { lo: [0, 0, 0], hi: b.dims }; const s = Math.max(...hi.map((v, a) => v - lo[a])); if (b.windy) { lo[0] -= 0.12 * s; hi[0] += 0.5 * s; hi[1] += 0.18 * s; if (b.tunnel && sc.place.type === 'tunnel') lo[1] -= 0.12 * s; } else { lo[0] -= 0.22 * s; hi[0] += 0.22 * s; hi[1] += 0.75 * s; } for (let a = 0; a < 3; a++) { lo[a] = Math.max(lo[a], 0); hi[a] = Math.min(hi[a], b.dims[a]); } return { lo, hi }; };
    this.fit = this.sides.map(s => fitBox(s.b)); const box = this.fit[0];
    const aspectOf = (q) => { const probe = frameCamera(box, 1000, 1000, { ...q, zoom: 1 }); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let c = 0; c < 8; c++) { const v = probe.project([c & 1 ? box.hi[0] : box.lo[0], c & 2 ? box.hi[1] : box.lo[1], c & 4 ? box.hi[2] : box.lo[2]]); x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]); } return (x1 - x0) / Math.max(1, y1 - y0); };
    this.L = layout(this.format, this.sides.length, clamp(aspectOf(cam), 0.3, 4), this.format.w ? 'auto' : sh.layout, !this.format.w && !!(sc.title || sc.question), sc.measure.what !== 'none' || sc.sides.some(q => q.label), sc.style);
    // long things in squarish pictures: walk round toward the front until they fill the picture
    if (!room && !flat && !top && sh.camera.az === null && !side) { const p = this.L.panels[0]; let best = cam.az, gap = 1e9; for (let az = -20; az >= -50; az -= 5) { const g = Math.abs(Math.log(aspectOf({ ...cam, az }) / (p.w / p.ih))) + 0.004 * Math.abs(az + 24); if (g < gap - 1e-6) { gap = g; best = az; } } cam.az = best; }
    for (let i = 0; i < this.sides.length; i++) {
      const s = this.sides[i], b = s.b; s.sliceAt = clamp(mid(b), 0.6 * b.dx, b.dims[axis] - 0.6 * b.dx); s.axis = axis; s.onSlice = sheet && sh.slice !== false; s.zoomTo = null;
      // the air that is drawn: the room, or the box around the things
      const region = room ? { lo: b.holes.length ? [0, 0, 0] : [...b.roomBox.lo], hi: b.holes.length ? [...b.dims] : [...b.roomBox.hi] } : { lo: [0, 0, 0], hi: [...b.dims] }, f = this.fit[i], long = Math.max(...f.hi.map((v, a) => v - f.lo[a])); if (!room && (!b.windy || !sheet)) { const sp = 0.35 * long; for (let a = 0; a < 3; a++) { region.lo[a] = Math.max(0, f.lo[a] - sp * (a === 0 ? (b.windy ? 0.9 : 1.2) : 0.6)); region.hi[a] = Math.min(b.dims[a], f.hi[a] + sp * (a === 0 ? (b.windy ? 2.2 : 1.4) : 0.6)); } } s.region = region; s.long = room ? Math.max(...b.roomBox.hi.map((v, a) => v - b.roomBox.lo[a])) : long / 1.6;
    }
  }
  // how many particles each picture gets: the number asked for, or what suits the look
  particles(s) { const n = this.scene.show.particles; return n ?? autoParticles(this.scene); }
  // field textures and particles; only needed again when the look itself changes
  dress() {
    const sh = this.scene.show; this.range = sh.range || Director.tuned.get(this.tuneKey()) || this.guessRange();
    for (const s of this.sides) {
      const b = s.b, axis = s.axis, at = s.sliceAt, box = { lo: [...s.region.lo], hi: [...s.region.hi] }; if (s.onSlice) { box.lo[axis] = Math.max(0, at - 3 * b.dx); box.hi[axis] = Math.min(b.dims[axis], at + 3 * b.dx); }
      s.draw?.destroy(); s.draw = this.R.attach(s.stage, s.flow, { streaks: s.flow ? this.particles(s) : 0, trail: sh.trail, axis: s.onSlice ? axis : -1, plane: at + (s.onSlice ? this.towardCamera(axis) * 0.25 * b.dx : 0), box, pressure: sh.what === 'pressure', life: s.onSlice ? 60 : 90 }); if (s.draw.n && this.made >= 0) for (let q = 0; q < s.draw.long; q++) this.R.moveStreaks(s.draw, this.scene.time.run / this.frames); // in the middle of a clip: trails that are already there
    }
  }
  // ---------- the live picture in the app ----------
  // what is read to get the number on the picture
  gauge(s) { for (const p of s.probes || []) p.read?.free?.(); s.probes = s.b.probes.map(p => ({ ...p, read: p.list.length ? s.flow.makeProbe(Uint32Array.from(p.list)) : null })); s.value = null; s.sum = s.n = 0; s.hist = []; }
  // Show a set that is being changed with the mouse. Only the picture: the air follows with swap() once the mouse lets go.
  restage(scene) {
    this.sides.forEach((s, k) => {
      const set = layOut(scene, k, { models: this.models, L: s.b.dims, off: s.b.off, prev: s.b.set }), f = set.surfaces; if (f.length !== s.stage.slots.length || !f.every((q, i) => s.stage.move(i, q.mesh))) { s.stage.destroy(); s.stage = new Stage(this.gpu, f, s.b.dims, s.b.dx); if (s.draw) s.draw.stage = s.stage; }
      s.b = { ...s.b, set, surfaces: f, mark: set.mark, holes: set.holes, placed: set.placed.map(q => ({ id: q.t.id, what: q.t.what, box: q.box, label: q.t.label || q.T.label })) };
    });
  }
  // The measuring point moved: the air goes on as it was, only the reading changes.
  remark(scene) {
    this.scene = { ...this.scene, measure: scene.measure }; this.sides.forEach((s, k) => { const set = layOut(scene, k, { models: this.models, L: s.b.dims, off: s.b.off, prev: s.b.set }); s.b.set = set; s.b.mark = set.mark; if (!s.flow || !set.mark) return; s.b.probes = [{ key: 'main', list: s.b.ball(set.mark, scene.measure.radius) }]; this.gauge(s); });
  }
  // Take over a changed clip without starting again, as far as that goes. False: load() it.
  update(scene) {
    const air = (q) => JSON.stringify([bare(q), q.time, q.measure.what, q.measure.radius]), spot = (q) => JSON.stringify(q.measure.at), worn = (q) => JSON.stringify(dressOf(q)), was = this.scene; if (!this.sides.length || was.sides.length !== scene.sides.length) return false;
    const range = this.range; if (air(was) !== air(scene)) { if (!this.swap(scene)) return false; this.scene = { ...scene, show: was.show }; } else { if (worn(was) !== worn(scene)) { this.restage(scene); this.scene = { ...this.scene, place: scene.place, things: scene.things, sides: scene.sides }; } if (spot(was) !== spot(scene)) this.remark(scene); } this.relook(scene); if (this.live && !scene.show.range && !was.show.range && was.show.what === scene.show.what) this.range = range; return true;
  }
  // Put a changed set into the air that is already moving. False when that can't be done (another
  // size of room, another top speed, another length): then load() has to start it again.
  swap(scene) {
    const now = this.scene; if (!this.sides[0]?.flow || scene.sides.length !== this.sides.length || JSON.stringify([scene.time, scene.place.type, scene.place.air]) !== JSON.stringify([now.time, now.place.type, now.place.air])) return false;
    const shared = sharedDomain(scene, this.models), next = scene.sides.map((_, k) => buildSide(scene, k, { models: this.models, cells: this.want, ...(shared || {}) }));
    if (!next.every((b, k) => { const a = this.sides[k].b; return ['nx', 'ny', 'nz'].every(q => b.grid[q] === a.grid[q]) && Math.abs(b.dx / a.dx - 1) < 1e-9 && Math.abs(b.opts.dt / a.opts.dt - 1) < 1e-6 && b.off.every((v, q) => Math.abs(v - a.off[q]) < 1e-9); })) { this.built = { want: this.want, sides: next }; return false; }
    this.scene = scene; next.forEach((b, k) => { const s = this.sides[k]; s.b = b; s.flow.wire(b.grid, b.air); s.stage.destroy(); s.stage = new Stage(this.gpu, b.surfaces, b.dims, b.dx); if (s.draw) s.draw.stage = s.stage; this.gauge(s); s.seen?.free(); s.seen = null; }); this.aim(); return true;
  }
  // Colours that fit the air that is really there: look over a few thousand cells now and then
  // and ease toward them. A whole clip watched this way saves the rough run before a video.
  async meter(last = false) {
    if (this.scene.show.range || this.fixedRange) return; const key = this.tuneKey(), known = Director.tuned.get(key); if (known) { this.range = known; return; } if (this.k <= 0) this.seenAll = []; const got = [], all = this.seenAll ||= [];
    await Promise.all(this.sides.map(async (s) => { s.seen ||= s.flow.makeProbe(this.inView(s.b, s, 5000)); const d = await s.seen(); this.gather(d, got); this.gather(d, all, 3); })).catch(() => {}); if (this.halt || key !== this.tuneKey() || !got.length) return;
    const r = this.rangeFor(got); if (r) this.range = this.range.map((v, i) => lerp(v, i ? Math.max(r[1], lerp(v, r[1], 0.3)) : Math.min(r[0], lerp(v, r[0], 0.3)), 0.35)); if (last) { const w = this.rangeFor(all); this.keep(key, w); if (w) this.range = w; }
  }
  towardCamera(axis) { const c = frameCamera(this.fit[0], 100, 100, this.cam).dir[axis]; return c >= 0 ? 1 : -1; }
  // change the look without rebuilding the air (camera, colours, sheet, theme, text)
  relook(scene) {
    const was = this.scene.show, key = (w) => JSON.stringify([w.what, w.look, w.slice, w.particles, w.trail]); this.scene = { ...this.scene, style: scene.style, stickers: scene.stickers, intro: scene.intro, ending: scene.ending, sound: scene.sound, title: scene.title, question: scene.question, show: scene.show, units: scene.units, theme: scene.theme, note: scene.note, comment: scene.comment, beats: scene.beats, result: scene.result, measure: { ...this.scene.measure, say: scene.measure.say, best: scene.measure.best }, sides: this.scene.sides.map((s, i) => ({ ...s, label: scene.sides[i]?.label ?? s.label })) }; this.aim(); if (key(was) !== key(scene.show) || !this.sides[0]?.draw) this.dress(); else if (scene.show.range) this.range = scene.show.range; else if (was.range) this.range = this.guessRange();
  }

  // A fast, rough run of the whole clip to see which colours it needs, so the scale fits
  // what really happens. Remembered, so the still picture, draft and video match.
  tuneKey() { const s = this.scene; return JSON.stringify([bare(s), s.show.what, s.show.look === 'whole', s.show.slice, s.time.run]); }
  // the cells that can be seen (near: the side they are seen on), at most `most` of them
  inView(b, near, most) {
    const { nx, ny, nz, dx } = b.grid, list = [], r = near.region; for (let z = 1, c = nx * ny; z < nz - 1; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, c++) { if ((b.grid.cells[c] >>> 18) & 3) continue; const q = [(x - 0.5) * dx, (y - 0.5) * dx, (z - 0.5) * dx]; if ((!near.onSlice || Math.abs(q[near.axis] - near.sliceAt) <= 0.75 * dx) && q.every((v, a) => v > r.lo[a] && v < r.hi[a])) list.push(c); }
    const step = Math.ceil(list.length / most); return Uint32Array.from(step > 1 ? list.filter((_, i) => i % step === 0) : list);
  }
  gather(d, got, every = 1) { const what = this.scene.show.what; for (let q = 0; q < d.length; q += 8 * every) got.push(what === 'heat' ? d[q + 4] : what === 'smoke' ? d[q + 5] : Math.hypot(d[q], d[q + 1], d[q + 2])); }
  // the colour scale that fits a pile of readings, or null
  rangeFor(got) {
    const what = this.scene.show.what, T0 = this.scene.place.air; got.sort((a, b) => a - b); const at = (f, l = got) => l[Math.max(0, Math.min(l.length - 1, Math.round(f * (l.length - 1))))]; let r;
    if (what === 'heat') { const far = this.scene.show.look === 'whole' ? 0.025 : 0.008; let lo = Math.min(at(far), T0 - 0.3), hi = Math.max(at(1 - far), T0 + 0.3); // a whole room: go by the room, not by the few cells inside a freezer or a flame
      if (hi - lo < 1.5) { const m = (lo + hi) / 2; lo = m - 0.75; hi = m + 0.75; } r = [lo, hi]; } else if (what === 'speed') r = [0, clamp(at(0.98), 0.15, 40)]; else { const seen = got.filter(v => v > 0.01); r = [0, clamp(seen.length ? at(0.9, seen) : 0.3, 0.04, 1)]; }
    return r.every(Number.isFinite) ? r.map(v => +v.toPrecision(3)) : null;
  }
  get fixedRange() { const w = this.scene.show.what; return w === 'pressure' || (w === 'speed' && this.sides[0].b.windy); } // these never need a look at the air first
  keep(key, r) { if (!r) return; Director.tuned.set(key, r); if (Director.tuned.size > 60) Director.tuned.delete(Director.tuned.keys().next().value); }
  async tune(shared, cells = 42000) {
    const sc = this.scene, key = this.tuneKey(); if (Director.tuned.has(key) || this.fixedRange) return; const got = [];
    for (let k = 0; k < this.sides.length; k++) {
      let many = cells, b = buildSide(sc, k, { models: this.models, cells, ...(shared || {}) }); while (b.air.vents.length < this.sides[k].b.air.vents.length && many < 5e5) { many *= 2; b = buildSide(sc, k, { models: this.models, cells: many, ...(shared || {}) }); } // an AC too small for the rough grid would not run
      const s = { b, flow: new this.FlowType(this.gpu, b.grid, b.opts, b.air) }, read = s.flow.makeProbe(this.inView(b, this.sides[k], 20000)), warm = this.sides[k].warm, run = Math.min(sc.time.run, 400);
      for (const u of [0.15, 0.4, 0.7, 1]) { await this.advance(s, warm + run * u); if (this.stop || this.halt) break; this.gather(await read(), got); } s.flow.destroy(); if (this.stop || this.halt) return;
    }
    this.keep(key, this.rangeFor(got));
  }
  guessRange() {
    const sc = this.scene, T0 = sc.place.air, b = this.sides.map(s => s.b); if (sc.show.what === 'speed') { if (sc.place.wind > 0 && sc.place.type !== 'room') return [0, sc.place.wind * 1.35]; return [0, clamp(Math.max(...b.map(q => q.opts.uChar)) * 0.4, 0.3, 4)]; }
    if (sc.show.what === 'pressure') return [-1, 1]; if (sc.show.what === 'smoke') return [0, 0.3];
    let up = 0, dn = 0; const H = sc.place.size?.[1] || 3; for (const q of b) { for (const t of q.side.things) { const T = THINGS[t.what]; for (const e of T?.air ? T.air(t.opts, T) : []) { if (e.watts > 0) up = Math.max(up, clamp(25 * Math.pow(e.watts / 1000, 2 / 3) * Math.pow(0.35 * H + 0.2, -5 / 3), 1.5, 45)); if (e.watts < 0) dn = Math.max(dn, e.push ? 8 : 5); if (e.hold !== undefined) (e.hold > T0 ? (up = Math.max(up, (e.hold - T0) * 0.6)) : (dn = Math.max(dn, (T0 - e.hold) * 0.6))); } for (const e of T?.start ? T.start(t.opts) : []) (e.temp > T0 ? (up = Math.max(up, (e.temp - T0) * 0.8)) : (dn = Math.max(dn, (T0 - e.temp) * 0.5))); if (t.heat?.temp !== undefined) (t.heat.temp > T0 ? (up = Math.max(up, (t.heat.temp - T0) * 0.3)) : (dn = Math.max(dn, (T0 - t.heat.temp) * 0.3))); if (t.heat?.watts) { const box = q.placed.find(g => g.id === t.id)?.box, D = box ? Math.sqrt(Math.max(0.01, (box.hi[0] - box.lo[0]) * (box.hi[2] - box.lo[2]))) : 0.5, dT = clamp(25 * Math.pow(Math.abs(t.heat.watts) * (1 - t.heat.radiant) / 1000, 2 / 3) * Math.pow(0.5 + 1.02 * D, -5 / 3), 1, 20); t.heat.watts > 0 ? (up = Math.max(up, dT)) : (dn = Math.max(dn, dT)); } } const p = q.side.place; if (p.openings.length && p.type === 'room') (p.outside > T0 ? (up = Math.max(up, p.outside - T0)) : (dn = Math.max(dn, T0 - p.outside))); if (p.walls !== 'insulated') (p.walls > T0 ? (up = Math.max(up, (p.walls - T0) * 0.5)) : (dn = Math.max(dn, (T0 - p.walls) * 0.5))); }
    if (up + dn < 1) up = 2; return [T0 - dn, T0 + up];
  }
  legend() {
    const sc = this.scene, w = sc.show.what, u = sc.units, r = this.range, T = (v) => Math.round(toUnit.temp(v, u)) + (u === 'us' ? '°F' : '°C'), V = (v) => { const q = toUnit.speed(v, u); return (q < 9.95 ? +q.toFixed(1) : Math.round(q)) + (u === 'us' ? ' mph' : ' km/h'); }; const scale = stopsOf(sc.show.scale) ? sc.show.scale : 'heat';
    if (w === 'heat') return { scale, lo: '≤' + T(r[0]), hi: '≥' + T(r[1]), label: 'air temperature' }; if (w === 'speed') return { scale, lo: V(r[0]), hi: '≥' + V(r[1]), label: 'air speed' }; if (w === 'smoke') return { scale, lo: 'clear', hi: 'thick', label: '' }; return { scale, lo: 'suction', hi: 'push', label: 'pressure on the surface' };
  }

  // Send one side's air on to time t (seconds, counted from its own start). Comes back as soon as it is ordered.
  async advance(s, t) {
    const f = s.flow; if (!f) return; let need = Math.ceil((t - f.time) / f.dt - 0.5); while (need > 0 && !this.stop && !this.halt) { const m = f.twin ? need : Math.min(need, this.gpu.pace.steps(f.n)); f.step(m); need -= m; if (!f.twin) await this.gpu.pace.sent(m * f.n); }
  }
  // Ask for this moment's number: a promise of it, or null when there is none.
  ask(s) {
    const M = this.scene.measure, sc = this.scene, f = s.flow, p = s.probes?.[0], g = s.b.grid; if (!f || M.what === 'none') return null;
    if (FORCE.has(M.what)) { if (Math.sqrt(g.front) < 9 * s.b.dx) return null; return f.forces().then(([F]) => { if (!F) return null; const q = 0.5 * AIR.rho * sc.place.wind ** 2 * g.front, raw = (M.what === 'lift' ? F[1] : F[0]) / (1 + 2 * g.blockage); return M.what === 'dragcoef' ? raw / Math.max(q, 1e-9) : raw; }); } // under 9 cells across: no number beats a wrong one
    if (M.what === 'escaped') return p?.read ? Promise.all([f.totals(), p.read()]).then(([t, d]) => { if (t.smoke <= 1e-9) return 0; let a = 0; for (let k = 0; k < d.length; k += 8) a += d[k + 5]; return clamp(1 - a / t.smoke, 0, 1); }) : Promise.resolve(0);
    return p?.read ? p.read().then((d) => { const c = M.what === 'speed' ? -1 : M.what === 'smoke' ? 5 : 4; let a = 0; for (let k = 0; k < d.length; k += 8) a += c < 0 ? Math.hypot(d[k], d[k + 1], d[k + 2]) : d[k + c]; return a / (d.length / 8); }) : null;
  }
  // Take the answer in: steadied a little for the picture, kept as it is for the final average.
  take(s, raw, t, dtVideo) {
    if (raw === null || raw === undefined) return; const what = this.scene.measure.what; if (FORCE.has(what)) { s.sum += raw; s.n++; s.value = s.sum / s.n; } else s.value = what === 'escaped' || s.value === null || dtVideo === 0 ? raw : lerp(s.value, raw, 1 - Math.exp(-dtVideo / (what === 'roomtemp' ? 0.05 : 0.45))); s.hist.push([t, raw]);
  }
  // The number that goes on the result card. Air at one spot jumps around, so that is
  // averaged over the last fifth of the run; err says how far such an average can still
  // be off by luck (from how much it moves between five stretches of that time).
  settled(s) {
    const M = this.scene.measure, run = this.scene.time.run, h = s.hist; if (s.value === null || !h.length) return { v: s.value, err: 0, span: 0 }; if (M.what === 'roomtemp' || M.what === 'escaped') return { v: h[h.length - 1][1], err: 0, span: 0 };
    const all = FORCE.has(M.what), from = all ? 0 : run * 0.8, w = h.filter(q => q[0] >= from - 1e-9 && (q[0] > 0 || h.length === 1)), mean = (l) => l.reduce((a, q) => a + q[1], 0) / Math.max(1, l.length); if (w.length < 10) return { v: s.value, err: 0, span: 0 };
    const v = mean(w), parts = [0, 1, 2, 3, 4].map(k => mean(w.slice(Math.floor(k * w.length / 5), Math.floor((k + 1) * w.length / 5)))), sd = Math.sqrt(parts.reduce((a, q) => a + (q - v) ** 2, 0) / 4); return { v, err: sd / Math.sqrt(5), span: all ? run : run * 0.2 };
  }
  get over() { return this.k >= this.frames; } // the run is finished
  finals() { return this.sides.map(s => (this.over ? this.settled(s).v : s.value)); }

  // Order everything up to frame k: the air, the numbers and, if wanted, its pictures.
  async send(k, pictures) {
    const N = this.frames, run = this.scene.time.run, tOf = (q) => run * clamp(q / N, 0, 1), got = [], off = () => this.stop || this.halt;
    if (this.made < 0) { for (const s of this.sides) { await this.advance(s, s.warm); if (off()) return null; got.push([s, 0, 0, quiet(this.ask(s))]); if (s.draw?.n) for (let q = 0; q < s.draw.long; q++) this.R.moveStreaks(s.draw, tOf(1) || 1e-3); } this.made = 0; }
    while (this.made < Math.min(k, N)) { const j = this.made + 1, t = tOf(j), dt = t - tOf(j - 1); for (const s of this.sides) { await this.advance(s, s.warm + t); if (off()) return null; s.flow?.sync?.(); if (s.draw?.n) this.R.moveStreaks(s.draw, dt); got.push([s, t, 1 / this.fps, quiet(this.ask(s))]); } this.made = j; }
    return { k, t: tOf(k), got, shots: pictures ? this.shoot(k) : null };
  }
  order(k, pictures = true) { let j = this.jobs.get(k); if (!j) { j = quiet(this.tail.then(() => (this.stop || this.halt ? null : this.send(k, pictures)))); this.tail = j; this.jobs.set(k, j); } return j; }
  // Wait for everything ordered up to frame k and take the numbers in, in order. Returns frame k's order, or null when stopped.
  async arrive(k) {
    let last = null; for (const q of [...this.jobs.keys()].sort((a, b) => a - b)) { if (q > k) break; last = await this.jobs.get(q); this.jobs.delete(q); if (!last) return null; for (const [s, t, dt, p] of last.got) { const v = p ? await p : null; if (!this.halt) this.take(s, v, t, dt); } } return last;
  }
  // Bring everything to frame k of the video and draw it into canvas context c (full format size times this.scale).
  // Before and after the run the picture stands still behind a card.
  async frame(k, c) {
    const n = this.frames + this.hold, j = k - (this.lead || 0); if (j >= 0 && j < n) return this.play(j, c); const first = j < 0, at = first ? 0 : n - 1; if (this.k !== at) await this.play(at, c); if (this.k !== at) return;
    await this.paint(at, c, k, this.card(first ? 'intro' : 'ending', (first ? k : j - n) / this.fps));
  }
  card(which, t) { const sc = this.scene, q = sc[which]; return q ? { card: q, title: q.text || (which === 'intro' ? sc.title : 'Follow for more'), line: q.line || (which === 'intro' && !q.text ? sc.question : ''), t, dur: q.for, last: which === 'ending', name: this.handle } : null; }
  // frame k of the run itself, then of the result
  async play(k, c) {
    if (k < this.k) { await this.tail.catch(() => {}); for (const s of this.sides) s.flow?.reset(); this.rewind(); }
    const f = this.sides[0]?.flow, ahead = f && !f.twin ? this.ahead ?? AHEAD : 0; if (k === this.k) { await this.paint(k, c); return; } for (let q = k; q <= Math.min(k + ahead, this.frames + this.hold - 1); q++) this.order(q);
    const o = await this.arrive(k); if (!o) return; this.k = k; this.t = o.t; await this.put(k, c, o.shots);
  }
  // Only the numbers, no pictures: for checking one detail level against another.
  async numbers(onStep = null) { const N = this.frames, far = this.sides[0]?.flow?.twin ? 0 : 6; for (let k = 0; k <= N; k++) { for (let q = k; q <= Math.min(k + far, N); q++) this.order(q, false); const o = await this.arrive(k); if (!o) return null; this.k = k; this.t = o.t; onStep?.(k, N); } return this.finals(); }
  // Where the camera is at moment u of the video (0 start, 1 end): degrees round and up from where it stands, and how much closer.
  pathAt(u) {
    const sh = this.scene.show, c = sh.camera, flat = sh.look === 'flat', orb = c.orbit, k = c.amount ?? 1; if (this.steady) return { az: 0, el: 0, zoom: 1 }; if (!c.move) return { az: flat ? 0 : orb > 40 ? orb * (u - 0.5) : 0.5 * orb * Math.sin((u - 0.5) * Math.PI), el: 0, zoom: 1 };
    const e = u * u * (3 - 2 * u), tilt = (d) => (flat ? 0 : clamp(this.cam.el + d, 1, 85) - this.cam.el), still = { az: 0, el: 0, zoom: 1 }; return { still, sway: { ...still, az: flat ? 0 : 7 * k * Math.sin((u - 0.5) * Math.PI) }, orbit: { ...still, az: flat ? 0 : 75 * k * (e - 0.5) }, push: { ...still, zoom: 1 + 0.5 * k * e }, pull: { ...still, zoom: 1 + 0.5 * k * (1 - e) }, rise: { ...still, el: tilt((-13 + 33 * e) * k), az: flat ? 0 : 5 * k * (e - 0.5) }, dive: { ...still, el: tilt(40 * k * (1 - e)), zoom: 1 + 0.12 * k * e } }[c.move] || still;
  }
  // Draw the air as it is now, at once (camera moves in the app's still picture). at: the frame of the video this is for.
  async paint(k, c, at, card = null) { await this.put(k, c, this.shoot(k, at), card); }
  // Order the pictures of frame k, one per side: [{ px: promise of pixels, w, h, mark, pins }]
  shoot(k, at = k + (this.lead || 0)) {
    const sc = this.scene, L = this.L, T = at / this.fps, total = this.total / this.fps, th = themeOf(sc), sh = sc.show, shots = [], way = this.pathAt(this.peek ?? T / Math.max(total, 1e-3)), tint = /^#/.test(sh.dots) ? rgbOf(sh.dots).map(v => v / 255) : null;
    const scale = stopsOf(sh.scale) ? sh.scale : 'heat', look = (u) => { const q = this.pathAt(u); return { ...this.cam, az: this.cam.az + q.az, el: this.cam.el + q.el }; };
    for (let i = 0; i < this.sides.length; i++) {
      const s = this.sides[i], p = L.panels[i], w = Math.max(16, Math.round(p.w * this.scale)), h = Math.max(16, Math.round(p.ih * this.scale)), flat = sh.look === 'flat', whole = s.zoomTo ||= fitFor([0, 0.25, 0.5, 0.75, 1].map(u => frameCamera(this.fit[i], w, h, look(u)).raw), this.cam.zoom), cam = frameCamera(this.fit[i], w, h, { ...this.cam, az: this.cam.az + way.az, el: this.cam.el + way.el, fit: way.zoom === 1 ? whole : this.closer(s, i, w, h, whole, way) }); s.flow?.sync?.();
      const base = sh.what === 'heat' ? s.b.side.place.air : 0, lo = this.range[0] - base, hi = this.range[1] - base, tw = this.towardCamera(s.axis), nrm = [0, 0, 0]; nrm[s.axis] = tw; const cut = flat || sh.cut ? { n: nrm, w: s.sliceAt * tw + 0.02 * s.b.dx } : null;
      const px = quiet(this.R.draw(s.draw, { w, h, cam, field: sh.what, min: lo, max: hi, scale, slice: s.onSlice ? { axis: s.axis, at: s.sliceAt, opacity: flat ? 1 : sh.what === 'heat' || sh.what === 'smoke' ? 0.9 : 0.94, box: s.region } : null, time: T, volume: sh.look === 'whole' ? sh.haze * (sh.what === 'smoke' ? 9 : sh.what === 'speed' ? (s.b.windy ? 1.3 : 3.2) : 2.2) * 4 / s.long : 0, still: s.b.windy && sh.what === 'speed' ? sc.place.wind : 0, fade: sc.place.type === 'room' ? 0 : 0.12 * Math.min(s.b.dims[0], s.b.dims[2]), stillOut: sh.what === 'heat' && s.b.holes.length ? s.b.side.place.outside - s.b.side.place.air : undefined, inside: s.b.roomBox, streak: s.draw.n ? Math.max(1.15, (p.w > 700 ? 2.5 : 2) * this.scale * clamp((s.onSlice ? 1 : 0.92) * Math.pow(6000 / Math.max(s.draw.n, 2000), 0.16), 0.6, 1.1)) * (sh.size ?? 1) : 0, streakShape: Math.max(0, Object.keys(SHAPES).indexOf(sh.shape)), streakColor: tint, streakTint: sh.dots === 'air' && !s.onSlice && sh.what !== 'smoke' ? 1 : 0, streakAlpha: sh.what === 'smoke' ? 0.5 : 0.9, streakSolid: Math.min(40, sh.opacity / Math.max(1 - sh.opacity, 1e-3) * (1 - OPACITY) / OPACITY), streakDepth: s.onSlice ? 0 : Math.hypot(...cam.eye.map((v, a) => v - (this.fit[i].lo[a] + this.fit[i].hi[a]) / 2)), streakSpeed: sh.what === 'speed' ? this.range[1] * 0.5 : Math.max(0.12, s.b.windy ? sc.place.wind : s.b.opts.uChar * 0.3), cut, bg: th.scene, ambient: th.ambient, sun: th.sun, floor: FLOORS[sc.place.floor][1], gridStep: (sc.style?.grid === false ? -1 : 1) * lineStep(s.long, sc.units), uRef: Math.max(sc.place.wind, 0.5), pressureMix: 0.12 })); s.eye = { cam, x: p.x, y: p.y + p.head, w: p.w, h: p.ih, pw: w, ph: h }; const m = s.b.mark ? cam.project(s.b.mark) : null; shots.push({ px, w, h, mark: m ? [m[0] / w, m[1] / h] : null, pins: this.pins(s, i, cam, w, h) });
    }
    return shots;
  }
  // Closer by way.zoom, drifting toward what the clip is about: the measuring point, or the thing in the wind.
  closer(s, i, w, h, f, way) { const b = s.b, t = b.mark || (b.bodies?.[0] ? b.bodies[0].box.lo.map((v, a) => (v + b.bodies[0].box.hi[a]) / 2) : this.fit[i].lo.map((v, a) => (v + this.fit[i].hi[a]) / 2)), q = frameCamera(this.fit[i], w, h, { ...this.cam, az: this.cam.az + way.az, el: this.cam.el + way.el, fit: f }).project(t), k = way.zoom, n = [clamp(2 * q[0] / w - 1, -1, 1), clamp(1 - 2 * q[1] / h, -1, 1)], go = 1 - k - 0.75 * (1 - 1 / k); return { s: k * f.s, x: k * f.x + n[0] * go, y: k * f.y + n[1] * go }; }
  // where the stickers of this picture are: the middle of their thing and how big it looks
  // Where the arrows, emoji, circles and name tags go in the picture of side i. n: which one, x, y: the
  // place it points at, w, h: how big its thing looks (all 0..1). With a point of its own (q.point) it
  // points at that spot of the thing instead of the middle of it.
  pins(s, i, cam, w, h) {
    const out = []; (this.scene.stickers || []).forEach((q, n) => {
      if (q.side !== undefined && q.side !== i) return; const b = s.b, t = Array.isArray(q.on) ? null : b.set.placed.find(r => r.t.id === q.on), at = Array.isArray(q.on) ? q.on.map((v, a) => v + b.off[a]) : q.on === 'spot' ? b.mark : null; if (!t && !at) return;
      const v = this.spanOf(t ? t.box : { lo: at, hi: at }, cam, w, h); if (t && q.point) { const c = cam.project(pointOf(t.m, q.point)); v.x = c[0] / w; v.y = c[1] / h; if (q.kind !== 'ring') v.w = v.h = 0; } if (v.x > -0.2 && v.x < 1.2 && v.y > -0.2 && v.y < 1.2) out.push({ s: t && q.kind === 'text' && !q.text ? { ...q, text: t.t.label || t.T.label } : q, n, ...v }); // a name tag with no words of its own says what it is on
    }); return out;
  }
  spanOf(B, cam, w, h) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let c = 0; c < 8; c++) { const v = cam.project([c & 1 ? B.hi[0] : B.lo[0], c & 2 ? B.hi[1] : B.lo[1], c & 4 ? B.hi[2] : B.lo[2]]); x0 = Math.min(x0, v[0]); x1 = Math.max(x1, v[0]); y0 = Math.min(y0, v[1]); y1 = Math.max(y1, v[1]); } return { x: (x0 + x1) / 2 / w, y: (y0 + y1) / 2 / h, w: (x1 - x0) / w, h: (y1 - y0) / h }; }
  // Put frame k together in canvas context c: pictures, words, numbers.
  async put(k, c, shots, card = null) {
    const sc = this.scene, N = this.frames, L = this.L, T = k / this.fps, images = [], marks = shots.map(q => q.mark), pins = shots.map(q => q.pins); for (const q of shots) images.push(this.env.toDrawable(await q.px, q.w, q.h)); if (this.halt) return;
    const inResult = k >= N && this.hold > 0, vals = this.values(inResult ? ease((k - N) / this.fps / 0.5) : 0), win = inResult ? this.winner() : null; c.save(); c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    compose(c, this.env, L, sc, { images, T, t: Math.min(this.t, sc.time.run), run: sc.time.run, clip: sc.time.clip, values: vals, marks, pins, card: card || this.shown || null, logo: this.logo || null, legend: this.legend(), phase: inResult ? 'result' : 'run', R: (k - N) / this.fps, winner: win, result: inResult ? this.resultText() : '', handle: this.handle, safe: this.safe, note: inResult && this.averaged() ? this.averaged() : sc.note || this.noteText() }); c.restore();
  }
  values(mix = 1) { const M = this.scene.measure, u = this.scene.units, f = this.over ? this.sides.map(s => this.settled(s)) : null, v = this.sides.map((s, i) => (f && s.value !== null ? lerp(s.value, f[i].v, mix) : s.value)); const real = v.filter(q => q !== null), fine = M.what.includes('temp') && real.length > 1 && Math.max(...real) - Math.min(...real) < 1.2; return this.sides.map((s, i) => (M.what !== 'none' && v[i] === null && s.flow && FORCE.has(M.what) ? { text: '–', say: this.live ? 'number comes with the video' : 'too small to measure' } : M.what === 'none' || v[i] === null ? null : { text: M.what === 'dragrel' ? (v[0] ? Math.round(100 * v[i] / v[0]) + '%' : '–') : showValue(M.what, v[i], u, fine), say: M.say || this.sayDefault() })); }
  averaged() { const s = this.sides[0], q = this.over && s.value !== null && this.scene.measure.what !== 'none' ? this.settled(s) : null; return q && q.span ? (FORCE.has(this.scene.measure.what) ? `Final numbers: average over the whole ${spanText(q.span)} shown` : `Final numbers: average of the last ${spanText(q.span)}`) : ''; }
  sayDefault() { const M = this.scene.measure, t = this.scene.things.find(q => q.id === M.at) || this.scene.sides.flatMap(s => s.add).find(q => q.id === M.at), n = t ? plainName(t.label || THINGS[t.what]?.label || '') : ''; if (['temp', 'speed', 'smoke'].includes(M.what) && n) return { temp: 'air at the ', speed: 'breeze at the ', smoke: 'smoke at the ' }[M.what] + n; return SAY[M.what] || ''; }
  // -1: too close to call, also when the gap is inside what luck could do
  winner(best = this.scene.measure.best) { const M = this.scene.measure, v = this.finals(); if (best === 'none' || this.sides.length < 2 || v.some(q => q === null)) return null; const key = v.map(q => (best === 'low' ? q : -q)), i = key.indexOf(Math.min(...key)), o = [...key].sort((a, b) => a - b), j = key.indexOf(o[1], o[1] === o[0] ? i + 1 : 0), span = Math.abs(o[1] - o[0]), size = Math.max(Math.abs(o[0]), Math.abs(o[1]), 1e-9), luck = this.over ? 2 * Math.hypot(this.settled(this.sides[i]).err, this.settled(this.sides[j]).err) : 0; const least = { temp: 0.5, roomtemp: 0.25, speed: 0.05, smoke: 0.002, escaped: 0.01 }[M.what] || 0; return span < luck || span < least || (!M.what.includes('temp') && span / size < 0.05) ? -1 : i; }
  // One honest sentence from the measured numbers. {A} {B} {C} {D} {diff} {ratio} {win} can be used in scene.result.
  resultText() {
    const sc = this.scene, M = sc.measure, u = sc.units, v = this.finals(), lab = sc.sides.map((s, i) => s.label || 'Side ' + 'ABCD'[i]), w = this.winner(), real = v.every(q => q !== null); const V = this.values().map(q => q?.text ?? '–'); if (M.what === 'none') return sc.result;
    const temp = M.what.includes('temp'), hi = real ? Math.max(...v) : 0, lo = real ? Math.min(...v) : 0, diff = temp ? `${(u === 'us' ? (hi - lo) * 1.8 : hi - lo).toFixed(hi - lo < 5 ? 1 : 0)}°${u === 'us' ? 'F' : 'C'}` : showValue(M.what, hi - lo, u), ratio = lo > 0 ? (hi / lo >= 9.95 ? Math.round(hi / lo) : +(hi / lo).toFixed(1)) + '×' : '', pc = hi > 0 ? Math.round((1 - lo / hi) * 100) + '%' : '';
    if (sc.result) return sc.result.replace(/\{(\w+)\}/g, (m, k) => ({ A: V[0], B: V[1], C: V[2], D: V[3], diff, ratio, percent: pc, win: w !== null && w >= 0 ? lab[w] : '' }[k] ?? m));
    if (!real) return ''; const n = this.sides.length, say = M.say || this.sayDefault(), one = (i) => (['drag', 'lift'].includes(M.what) ? `${V[i]} ${say}` : V[i]); if (n === 1) return `${V[0]} ${say}`.trim(); const hot = v.indexOf(hi), cold = v.indexOf(lo);
    if (w === -1 || (w === null && n === 2 && this.winner('low') === -1)) { if (n === 2) return temp ? `Basically a tie: ${diff} apart` : 'Too close to call'; const o = v.map((q, i) => i).sort((p, q) => (M.best === 'high' ? v[q] - v[p] : v[p] - v[q])); return `${lab[o[0]]} and ${lab[o[1]]}: too close to call`; }
    if (n > 2 && w !== null) return `${lab[w]} wins: ${one(w)}`; const up = M.best === 'high' || (w === null), i = w ?? (hot), big = lo > 0 && hi / lo > 1.9;
    if (M.what === 'speed' && hi > 0.1 && lo < 0.04 * hi) return `${lab[cold]}: almost no ${M.best === 'low' ? 'wind' : 'breeze'}`; if (temp) return up ? `${lab[hot]}: ${diff} warmer` : `${lab[cold]}: ${diff} cooler`; const noun = { speed: ['the breeze', 'less wind'], drag: ['the drag', 'less drag'], dragrel: ['the drag', 'less drag'], dragcoef: ['the drag', 'less drag'], lift: ['the lift', 'less lift'], smoke: ['as much', 'less'], escaped: ['as much', 'less'] }[M.what] || ['as much', 'less'];
    if (!up && hi > 0 && lo < 0.02 * hi && ['smoke', 'escaped'].includes(M.what)) return `${lab[i]}: almost none`; return up ? (ratio ? `${lab[i]}: ${ratio} ${noun[0]}` : `${lab[i]}: ${one(i)}`) : big && M.what !== 'speed' ? `${lab[i]}: ${ratio} ${noun[1]}` : `${lab[i]}: ${pc} ${noun[1]}`;
  }
  noteText() { const b = this.sides[0].b, sc = this.scene, n = this.sides.reduce((a, s) => a + s.b.fluidCells, 0); return `3D simulation, ${n >= 1e6 ? (n / 1e6).toFixed(1) + ' million' : Math.round(n / 1000) + ',000'} air cells${b.windy ? `, ${showValue('speed', sc.place.wind, sc.units)} wind` : ''}`; }
  // checks shown beside the clip: is the grid fine enough, does the heat add up?
  async report() { const o = []; for (const s of this.sides) { const b = s.b, r = { cells: b.fluidCells, dx: b.dx, steps: s.flow?.steps ?? 0, seconds: s.flow?.time ?? 0, value: s.value }; if (s.flow) { const t = await s.flow.totals(); r.heatInAir = t.heat * AIR.rho * AIR.cp * b.dx ** 3; } if (b.grid.front) { r.front = b.grid.front; r.blockage = b.grid.blockage; } o.push(r); } return o; }
}
Director.tuned = new Map();
