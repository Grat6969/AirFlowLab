// Scenario: fill in defaults, then turn the room into a voxel grid for the solver.
//
// Coordinates: x = room width (left to right), y = up, z = depth (back wall
// z=0 to front wall z=depth). yaw 0 points to +z, 90 to +x.
// Grid cell (i,j,k) spans world [(i-1)dx, i dx] etc.; cells 0 and n-1 on each
// axis are the walls, floor and ceiling.

export const KIND = { FLUID: 0, WALL: 1, SOLID: 2, BODY: 3, INLET: 4, OUTLET: 5 };
export const OBJ = { NONE: 0, FAN: 1, INLET: 2, OUTLET: 3, HEATER: 4 };
export const PARTS = ['head', 'torso', 'arms', 'legs'];
// Skin area share of each part (DuBois body, 1.8 m2), head includes neck,
// arms include hands, legs include feet.
export const PART_AREA = [0.13, 0.63, 0.34, 0.70];
export const OBJ_STRIDE = 12; // floats per object (3 x vec4)

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : (typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : d));

let uidCounter = 1;
export function newId() { return 'o' + Date.now().toString(36) + (uidCounter++).toString(36); }

export function normalizeScenario(s, cat) {
  s = JSON.parse(JSON.stringify(s || {}));
  const out = { name: typeof s.name === 'string' && s.name ? s.name : 'My room', room: {}, person: {}, objects: [], sim: {} };
  for (const [k, f] of Object.entries(cat.room)) out.room[k] = clamp(num(s.room?.[k], f.default), f.min, f.max);
  const p = s.person || {};
  for (const [k, f] of Object.entries(cat.person)) {
    if (f.options) out.person[k] = f.options.includes(p[k]) ? p[k] : f.default;
    else out.person[k] = num(p[k], f.default);
  }
  out.person.height = clamp(out.person.height, 1.4, 2.1);
  out.person.yaw = ((out.person.yaw % 360) + 360) % 360;
  out.person.x = clamp(out.person.x, 0.2, out.room.width - 0.2);
  out.person.z = clamp(out.person.z, 0.2, out.room.depth - 0.2);
  out.sim.quality = cat.sim.quality.options.includes(s.sim?.quality) ? s.sim.quality : cat.sim.quality.default;
  for (const o of Array.isArray(s.objects) ? s.objects : []) {
    const t = cat.types[o?.type];
    if (!t) continue;
    const n = { id: typeof o.id === 'string' && o.id ? o.id : newId(), type: o.type };
    for (const [k, d] of Object.entries(t.defaults)) {
      const v = o[k];
      if (typeof d === 'number') n[k] = num(v, d);
      else if (typeof d === 'boolean') n[k] = typeof v === 'boolean' ? v : d;
      else {
        const opts = cat.field_info[k]?.options || (k === 'kind' ? t.kinds : null);
        n[k] = typeof v === 'string' && v && (!opts || opts.includes(v)) ? v : d;
      }
    }
    if (t.speeds) n.speed = o.speed == null || o.speed === '' ? null : clamp(num(o.speed, null) ?? 0, 0, 8);
    if (n.name == null) n.name = typeof o.name === 'string' && o.name ? o.name : t.label;
    if (n.yaw != null) n.yaw = ((n.yaw % 360) + 360) % 360;
    out.objects.push(n);
  }
  return out;
}

export function fanSpeed(o, cat) {
  const t = cat.types[o.type];
  if (o.speed != null && o.speed !== '') return +o.speed;
  return t.speeds ? t.speeds[o.setting] ?? t.speeds.medium : 0;
}

// Unit vector from yaw (deg) and pitch (deg, up positive).
export function dirFrom(yaw, pitch = 0) {
  const a = yaw * Math.PI / 180, p = pitch * Math.PI / 180;
  return [Math.sin(a) * Math.cos(p), Math.sin(p), Math.cos(a) * Math.cos(p)];
}

const WALLS = {
  back: { axis: 2, side: 0, inward: [0, 0, 1], along: 0 },
  front: { axis: 2, side: 1, inward: [0, 0, -1], along: 0 },
  left: { axis: 0, side: 0, inward: [1, 0, 0], along: 2 },
  right: { axis: 0, side: 1, inward: [-1, 0, 0], along: 2 },
};
export function wallYaw(wall) { return { back: 0, front: 180, left: 90, right: 270 }[wall]; }

// A point on a wall, d metres into the room.
export function wallPoint(room, wall, along, y, d = 0) {
  switch (wall) {
    case 'back': return [along, y, d];
    case 'front': return [along, y, room.depth - d];
    case 'left': return [d, y, along];
    default: return [room.width - d, y, along];
  }
}

// ---------- body model ----------
// Capsules in a standing frame: x across, y up, z forward (where the face looks).
function standingCaps(s) {
  const c = [];
  const cap = (a, b, r, part) => c.push({ a: a.map(v => v * s), b: b.map(v => v * s), r: r * s, part });
  cap([0, 1.63, 0.01], [0, 1.63, 0.01], 0.105, 0); // head
  cap([0, 1.44, 0], [0, 1.53, 0], 0.06, 0); // neck
  for (const sx of [-1, 1]) {
    cap([0.065 * sx, 0.92, -0.01], [0.075 * sx, 1.36, -0.01], 0.12, 1); // torso halves
    cap([0.21 * sx, 1.39, -0.01], [0.235 * sx, 1.12, -0.01], 0.045, 2); // upper arm
    cap([0.235 * sx, 1.12, -0.01], [0.25 * sx, 0.86, 0.01], 0.04, 2); // forearm
    cap([0.25 * sx, 0.79, 0.015], [0.25 * sx, 0.79, 0.015], 0.045, 2); // hand
    cap([0.095 * sx, 0.86, 0], [0.1 * sx, 0.48, 0], 0.075, 3); // thigh
    cap([0.1 * sx, 0.48, 0], [0.1 * sx, 0.09, -0.01], 0.052, 3); // shin
    cap([0.1 * sx, 0.04, -0.03], [0.1 * sx, 0.04, 0.15], 0.04, 3); // foot
  }
  return c;
}
function sittingCaps(s, seat) {
  const c = [];
  const d = 0.88 * s - (seat + 0.07); // how far the upper body drops
  for (const k of standingCaps(s)) {
    if (k.part === 0 || k.part === 1) c.push({ ...k, a: [k.a[0], k.a[1] - d, k.a[2]], b: [k.b[0], k.b[1] - d, k.b[2]] });
  }
  const cap = (a, b, r, part) => c.push({ a, b, r: r * s, part });
  const hip = seat + 0.07;
  for (const sx of [-1, 1]) {
    cap([0.21 * sx * s, 1.39 * s - d, -0.01], [0.235 * sx * s, 1.12 * s - d, -0.03], 0.045, 2);
    cap([0.235 * sx * s, 1.12 * s - d, -0.03], [0.2 * sx * s, hip + 0.1, 0.28 * s], 0.04, 2);
    cap([0.19 * sx * s, hip + 0.1, 0.33 * s], [0.19 * sx * s, hip + 0.1, 0.33 * s], 0.045, 2);
    cap([0.1 * sx * s, hip, 0], [0.1 * sx * s, hip, 0.42 * s], 0.075, 3);
    cap([0.1 * sx * s, hip - 0.04, 0.44 * s], [0.1 * sx * s, 0.09, 0.46 * s], 0.052, 3);
    cap([0.1 * sx * s, 0.04, 0.42 * s], [0.1 * sx * s, 0.04, 0.6 * s], 0.04, 3);
  }
  return c;
}

function supportUnder(scen, x, z, kinds) {
  let top = null;
  for (const o of scen.objects) {
    if (o.type !== 'box' || !kinds.includes(o.kind)) continue;
    // into the box's frame (width along local x, depth along local z), as boxTest does
    const a = o.yaw * Math.PI / 180, dx = x - o.x, dz = z - o.z;
    const ux = dx * Math.cos(a) - dz * Math.sin(a), uz = dx * Math.sin(a) + dz * Math.cos(a);
    if (Math.abs(ux) <= o.width / 2 + 0.05 && Math.abs(uz) <= o.depth / 2 + 0.05) top = Math.max(top ?? 0, o.y + o.height);
  }
  return top;
}

// World-space capsules for one person, plus any furniture they need (a chair).
export function bodyGeometry(scen, p) {
  const s = p.height / 1.75;
  const yaw = p.yaw * Math.PI / 180;
  const fwd = [Math.sin(yaw), 0, Math.cos(yaw)], right = [Math.cos(yaw), 0, -Math.sin(yaw)];
  const extra = [];
  let caps, toWorld;
  if (p.posture === 'lying') {
    const top = supportUnder(scen, p.x, p.z, ['bed', 'couch']) ?? 0.0;
    // standing y -> along yaw (head end), standing z -> up, standing x -> across
    const yc = 0.9 * s;
    toWorld = (v) => [p.x + right[0] * v[0] + fwd[0] * (v[1] - yc), top + 0.125 * s + v[2], p.z + right[2] * v[0] + fwd[2] * (v[1] - yc)];
    caps = standingCaps(s);
  } else if (p.posture === 'sitting') {
    let seat = supportUnder(scen, p.x, p.z, ['bed', 'couch']);
    if (seat == null) {
      seat = 0.46;
      // auto chair: seat and backrest
      const back = [p.x - fwd[0] * 0.2, p.z - fwd[2] * 0.2];
      extra.push({ c: [p.x + fwd[0] * 0.17, seat - 0.04, p.z + fwd[2] * 0.17], h: [0.24, 0.04, 0.24], yaw: p.yaw });
      extra.push({ c: [back[0], seat + 0.32, back[1]], h: [0.24, 0.3, 0.03], yaw: p.yaw });
    }
    caps = sittingCaps(s, seat);
    toWorld = (v) => [p.x + right[0] * v[0] + fwd[0] * v[2], v[1], p.z + right[2] * v[0] + fwd[2] * v[2]];
  } else {
    caps = standingCaps(s);
    toWorld = (v) => [p.x + right[0] * v[0] + fwd[0] * v[2], v[1], p.z + right[2] * v[0] + fwd[2] * v[2]];
  }
  let world = caps.map(k => ({ a: toWorld(k.a), b: toWorld(k.b), r: k.r, part: k.part }));
  if (p.posture === 'lying') {
    // let every limb settle onto the mattress (or floor)
    const top = supportUnder(scen, p.x, p.z, ['bed', 'couch']) ?? 0.0;
    world = world.map(k => {
      const drop = Math.min(k.a[1], k.b[1]) - k.r - top;
      if (drop <= 0) return k;
      return { ...k, a: [k.a[0], k.a[1] - drop, k.a[2]], b: [k.b[0], k.b[1] - drop, k.b[2]] };
    });
  }
  return { caps: world, extra, scale: s };
}

// ---------- voxelizer ----------
export function cellSizeFor(scen, cat, maxCells) {
  let dx = cat.sim.cell_size[scen.sim.quality] || 0.04;
  const vol = scen.room.width * scen.room.depth * scen.room.height;
  while (vol / (dx * dx * dx) > maxCells) dx *= 1.1;
  return dx;
}

export function buildGrid(scen, cat, dx) {
  const R = scen.room;
  const nxi = Math.max(8, Math.round(R.width / dx)), nyi = Math.max(8, Math.round(R.height / dx)), nzi = Math.max(8, Math.round(R.depth / dx));
  const nx = nxi + 2, ny = nyi + 2, nz = nzi + 2, n = nx * ny * nz;
  const flags = new Uint32Array(n);
  const bodyInfo = new Uint32Array(n);
  const owner = new Int32Array(n).fill(-1); // index into scen.objects for picking/display; -1 nobody's, -2 and below: the chair of person 0, 1, ...
  const idx = (i, j, k) => i + nx * (j + ny * k);
  const warnings = [];
  // walls, floor, ceiling
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (i === 0 || j === 0 || k === 0 || i === nx - 1 || j === ny - 1 || k === nz - 1) flags[idx(i, j, k)] = KIND.WALL;
  }
  const cellOf = (x, y, z) => [Math.floor(x / dx) + 1, Math.floor(y / dx) + 1, Math.floor(z / dx) + 1];
  const centre = (i, j, k) => [(i - 0.5) * dx, (j - 0.5) * dx, (k - 0.5) * dx];
  const inRoom = (i, j, k) => i >= 1 && j >= 1 && k >= 1 && i <= nx - 2 && j <= ny - 2 && k <= nz - 2;

  const objs = []; // solver objects: {type, dir, speed, temp, heat, normal, ext, src}
  const addObj = (o) => { objs.push(o); return objs.length; }; // 1-based id

  // Visit every cell whose centre satisfies test(x,y,z) inside the world box [lo, hi].
  function forCells(lo, hi, test, fn, includeWalls = false) {
    const a = cellOf(lo[0], lo[1], lo[2]), b = cellOf(hi[0], hi[1], hi[2]);
    const m = includeWalls ? 0 : 1;
    for (let k = Math.max(m, a[2] - 1); k <= Math.min(nz - 1 - m, b[2] + 1); k++)
      for (let j = Math.max(m, a[1] - 1); j <= Math.min(ny - 1 - m, b[1] + 1); j++)
        for (let i = Math.max(m, a[0] - 1); i <= Math.min(nx - 1 - m, b[0] + 1); i++) {
          const c = centre(i, j, k);
          if (test(c[0], c[1], c[2])) fn(idx(i, j, k), i, j, k);
        }
  }
  // Oriented box: centre c, half sizes h (x across, y up, z forward before yaw), yaw deg, optional pitch.
  function boxTest(c, h, yaw, pitch = 0) {
    const ay = yaw * Math.PI / 180, ap = pitch * Math.PI / 180;
    const cy = Math.cos(ay), sy = Math.sin(ay), cp = Math.cos(ap), sp = Math.sin(ap);
    const ex = Math.max(h[0], dx * 0.5), ey = Math.max(h[1], dx * 0.5), ez = Math.max(h[2], dx * 0.5);
    return (x, y, z) => {
      const dx_ = x - c[0], dy = y - c[1], dz = z - c[2];
      // undo yaw: local x = right, local z = forward
      let lx = dx_ * cy - dz * sy, lz = dx_ * sy + dz * cy, ly = dy;
      // undo pitch around local x
      const lz2 = lz * cp + ly * sp, ly2 = -lz * sp + ly * cp;
      return Math.abs(lx) <= ex && Math.abs(ly2) <= ey && Math.abs(lz2) <= ez;
    };
  }
  function boxBounds(c, h) {
    const r = Math.hypot(h[0], h[1], h[2]) + dx;
    return [[c[0] - r, c[1] - r, c[2] - r], [c[0] + r, c[1] + r, c[2] + r]];
  }
  function fillBox(c, h, yaw, pitch, fn) {
    const [lo, hi] = boxBounds(c, h);
    forCells(lo, hi, boxTest(c, h, yaw, pitch), fn);
  }
  function fillDisk(c, dir, radius, thick, fn) {
    const r = Math.max(radius, dx * 0.75), t = Math.max(thick, dx * 1.01) / 2;
    forCells([c[0] - r - t, c[1] - r - t, c[2] - r - t], [c[0] + r + t, c[1] + r + t, c[2] + r + t], (x, y, z) => {
      const v = [x - c[0], y - c[1], z - c[2]];
      const a = v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2];
      const rr = Math.hypot(v[0] - a * dir[0], v[1] - a * dir[1], v[2] - a * dir[2]);
      return Math.abs(a) <= t && rr <= r;
    }, fn);
  }
  // A rectangle on a wall/floor/ceiling boundary layer.
  function wallPatch(wall, along, y0, w, h, fn) {
    const W = WALLS[wall];
    const lo = W.along === 0 ? cellOf(along - w / 2, y0, 0) : cellOf(0, y0, along - w / 2);
    const hi = W.along === 0 ? cellOf(along + w / 2, y0 + h, 0) : cellOf(0, y0 + h, along + w / 2);
    const fixed = W.side === 0 ? 0 : (W.axis === 0 ? nx - 1 : nz - 1);
    let count = 0;
    const jl = clamp(lo[1], 1, ny - 2), jh = clamp(Math.max(hi[1] - 1, lo[1]), 1, ny - 2);
    const al = W.along === 0 ? clamp(lo[0], 1, nx - 2) : clamp(lo[2], 1, nz - 2);
    const ah = W.along === 0 ? clamp(Math.max(hi[0] - 1, lo[0]), 1, nx - 2) : clamp(Math.max(hi[2] - 1, lo[2]), 1, nz - 2);
    for (let j = jl; j <= jh; j++) for (let a = al; a <= ah; a++) {
      const id = W.axis === 0 ? idx(fixed, j, a) : idx(a, j, fixed);
      fn(id); count++;
    }
    return count;
  }
  function floorCeilPatch(top, x, z, w, l, fn) {
    const lo = cellOf(x - w / 2, 0, z - l / 2), hi = cellOf(x + w / 2, 0, z + l / 2);
    const j = top ? ny - 1 : 0;
    for (let k = clamp(lo[2], 1, nz - 2); k <= clamp(Math.max(hi[2] - 1, lo[2]), 1, nz - 2); k++)
      for (let i = clamp(lo[0], 1, nx - 2); i <= clamp(Math.max(hi[0] - 1, lo[0]), 1, nx - 2); i++) fn(idx(i, j, k));
  }
  const set = (kind, obj, src) => (id) => { flags[id] = kind | (obj << 4); if (src != null) owner[id] = src; };
  const setIfFree = (kind, obj, src) => (id) => {
    const kd = flags[id] & 15;
    if (kd === KIND.FLUID || (kd === KIND.WALL && kind !== KIND.SOLID)) { flags[id] = kind | (obj << 4); if (src != null) owner[id] = src; }
  };

  const bodies = []; // filled below
  const persons = [{ ...scen.person, name: 'You', isYou: true }, ...scen.objects.filter(o => o.type === 'person').map(o => ({ ...o, isYou: false, cover: 'none', clothing: 'light' }))].slice(0, 4);

  // 1. Furniture and chairs (solid)
  scen.objects.forEach((o, oi) => {
    if (o.type === 'box') fillBox([o.x, o.y + o.height / 2, o.z], [o.width / 2, o.height / 2, o.depth / 2], o.yaw, 0, set(KIND.SOLID, 0, oi));
  });
  const geoms = persons.map(p => bodyGeometry(scen, p));
  geoms.forEach((g, who) => g.extra.forEach(b => fillBox(b.c, b.h, b.yaw, 0, setIfFree(KIND.SOLID, 0, -2 - who))));  // the chair that comes with someone sitting: below -1 it is theirs

  // 2. Heat sources (air flows through them; heat goes into that air)
  scen.objects.forEach((o, oi) => {
    if (o.type !== 'heat_source') return;
    const id = addObj({ type: OBJ.HEATER, power: o.power, cells: 0, src: oi });
    fillBox([o.x, o.y + o.height / 2, o.z], [o.width / 2, o.height / 2, o.depth / 2], o.yaw, 0, (c) => {
      if ((flags[c] & 15) === KIND.FLUID) { flags[c] = KIND.FLUID | (id << 4); owner[c] = oi; objs[id - 1].cells++; }
    });
    if (!objs[id - 1].cells) warnings.push(`${o.name} is inside something solid, so its heat goes nowhere.`);
  });

  // 3. Fans, AC units, vents, openings
  let inletCount = 0, outletCount = 0;
  scen.objects.forEach((o, oi) => {
    const t = cat.types[o.type];
    const sp = fanSpeed(o, cat);
    switch (o.type) {
      case 'box_fan': case 'pedestal_fan': case 'desk_fan': case 'tower_fan': {
        const dir = dirFrom(o.yaw, o.pitch || 0);
        const id = addObj({ type: OBJ.FAN, dir, speed: sp, yaw: o.yaw, pitch: o.pitch || 0, osc: o.oscillate ? (o.osc_angle || 70) : 0, cells: 0, src: oi });
        const mark = (c) => { if ((flags[c] & 15) === KIND.FLUID && ((flags[c] >> 4) === 0)) { flags[c] = KIND.FLUID | (id << 4); owner[c] = oi; objs[id - 1].cells++; } };
        const thick = Math.max(0.08, 2.2 * dx);
        if (o.type === 'box_fan') {
          fillBox([o.x, o.y, o.z], [o.size / 2, o.size / 2, thick / 2], o.yaw, o.pitch || 0, mark);
        } else if (o.type === 'tower_fan') {
          const back = [o.x - dir[0] * 0.09, o.y, o.z - dir[2] * 0.09];
          fillBox([back[0], (o.y + o.height / 2 + 0.1) / 2, back[2]], [0.1, (o.y + o.height / 2 + 0.1) / 2, 0.06], o.yaw, 0, setIfFree(KIND.SOLID, 0, oi));
          fillBox([o.x + dir[0] * 0.02, o.y, o.z + dir[2] * 0.02], [o.width / 2, o.height / 2, thick / 2], o.yaw, 0, mark);
        } else {
          fillDisk([o.x, o.y, o.z], dir, o.size / 2, thick, mark);
          // motor behind the blades
          const m = [o.x - dir[0] * (thick / 2 + 0.06), o.y - dir[1] * (thick / 2 + 0.06), o.z - dir[2] * (thick / 2 + 0.06)];
          fillBox(m, [0.06 * (o.size / 0.4) + 0.02, 0.06 * (o.size / 0.4) + 0.02, 0.05], o.yaw, o.pitch || 0, setIfFree(KIND.SOLID, 0, oi));
          if (o.type === 'pedestal_fan') fillBox([m[0], (m[1] - 0.06) / 2, m[2]], [0.02, Math.max(0.02, (m[1] - 0.06) / 2), 0.02], 0, 0, setIfFree(KIND.SOLID, 0, oi));
        }
        if (!objs[id - 1].cells) warnings.push(`${o.name} is blocked by something solid.`);
        break;
      }
      case 'ceiling_fan': {
        const y = R.height - o.drop;
        const dir = o.direction === 'up' ? [0, 1, 0] : [0, -1, 0];
        const id = addObj({ type: OBJ.FAN, dir, speed: sp, yaw: 0, pitch: o.direction === 'up' ? 90 : -90, osc: 0, cells: 0, src: oi });
        fillDisk([o.x, y, o.z], [0, 1, 0], o.diameter / 2, Math.max(0.08, 2.2 * dx), (c) => {
          if ((flags[c] & 15) === KIND.FLUID) { flags[c] = KIND.FLUID | (id << 4); owner[c] = oi; objs[id - 1].cells++; }
        });
        fillBox([o.x, y + 0.03, o.z], [0.09, 0.07, 0.09], 0, 0, setIfFree(KIND.SOLID, 0, oi)); // motor
        fillBox([o.x, (y + R.height) / 2 + 0.05, o.z], [0.02, Math.max(0.02, (R.height - y) / 2 - 0.05), 0.02], 0, 0, setIfFree(KIND.SOLID, 0, oi)); // rod
        break;
      }
      case 'window_ac': case 'minisplit': case 'portable_ac': {
        let c, h, yaw, sup, ret;
        const louver = o.louver || 0;
        if (o.type === 'window_ac') {
          yaw = wallYaw(o.wall); const dIn = 0.14;
          c = wallPoint(R, o.wall, o.along, o.y, dIn); h = [o.width / 2, 0.19, dIn];
          sup = { face: 'front', y0: 0.02, y1: 0.19 }; ret = { face: 'front', y0: -0.19, y1: -0.03 };
        } else if (o.type === 'minisplit') {
          yaw = wallYaw(o.wall); const dIn = 0.11;
          c = wallPoint(R, o.wall, o.along, o.y, dIn); h = [o.width / 2, 0.14, dIn];
          sup = { face: 'bottom' }; ret = { face: 'top' };
        } else {
          yaw = o.yaw; c = [o.x, 0.38, o.z]; h = [0.22, 0.38, 0.18];
          sup = { face: 'top' }; ret = { face: 'back' };
        }
        const fwd = dirFrom(yaw, 0);
        // the unit's body
        fillBox(c, h, yaw, 0, setIfFree(KIND.SOLID, 0, oi));
        const supDir = o.type === 'portable_ac' ? dirFrom(yaw, clamp(louver, 0, 90)) : dirFrom(yaw, louver);
        const sid = addObj({ type: OBJ.INLET, dir: supDir, speed: sp, temp: o.temp, cells: 0, src: oi });
        const rid = addObj({ type: OBJ.OUTLET, normal: fwd.map(v => -v), ext: R.air_temp, cells: 0, src: oi, internal: true });
        const faceCells = (face, y0, y1, id, kind) => {
          // cells of the box that touch the room on one face
          const test = boxTest(c, h, yaw, 0);
          const [lo, hi] = boxBounds(c, h);
          const ay = yaw * Math.PI / 180, cy = Math.cos(ay), sy = Math.sin(ay);
          forCells(lo, hi, (x, y, z) => {
            if (!test(x, y, z)) return false;
            const dxw = x - c[0], dz = z - c[2], ly = y - c[1];
            const lz = dxw * sy + dz * cy;
            if (face === 'front') return lz > h[2] - dx && (y0 == null || (ly >= y0 && ly <= y1));
            if (face === 'back') return lz < -h[2] + dx && ly < 0;
            if (face === 'top') return ly > h[1] - dx && (o.type !== 'portable_ac' || lz > 0);
            if (face === 'bottom') return ly < -h[1] + dx && lz > 0;
            return false;
          }, (cid) => { flags[cid] = kind | (id << 4); owner[cid] = oi; objs[id - 1].cells++; });
        };
        faceCells(sup.face, sup.y0, sup.y1, sid, KIND.INLET);
        faceCells(ret.face, ret.y0, ret.y1, rid, KIND.OUTLET);
        inletCount++;
        break;
      }
      case 'ceiling_vent': case 'floor_vent': {
        const top = o.type === 'ceiling_vent';
        const id = addObj({ type: OBJ.INLET, dir: [0, top ? -1 : 1, 0], speed: sp, temp: o.temp, cells: 0, src: oi });
        floorCeilPatch(top, o.x, o.z, top ? o.size : o.width, top ? o.size : o.length, (c) => { flags[c] = KIND.INLET | (id << 4); owner[c] = oi; objs[id - 1].cells++; });
        inletCount++;
        break;
      }
      case 'window': {
        const id = addObj({ type: OBJ.OUTLET, normal: WALLS[o.wall].inward.map(v => -v), ext: o.outdoor_temp, cells: 0, src: oi });
        wallPatch(o.wall, o.along, o.y, o.width, Math.max(dx, o.height * o.open_fraction), (c) => { flags[c] = KIND.OUTLET | (id << 4); owner[c] = oi; objs[id - 1].cells++; });
        outletCount++;
        break;
      }
      case 'door': {
        const id = addObj({ type: OBJ.OUTLET, normal: WALLS[o.wall].inward.map(v => -v), ext: o.hallway_temp, cells: 0, src: oi });
        wallPatch(o.wall, o.along, 0, o.width, o.open ? o.height : Math.min(dx, 0.04), (c) => { flags[c] = KIND.OUTLET | (id << 4); owner[c] = oi; objs[id - 1].cells++; });
        outletCount++;
        break;
      }
      case 'window_fan': {
        const inward = WALLS[o.wall].inward;
        const dir = o.mode === 'exhaust' ? inward.map(v => -v) : inward;
        const id = addObj({ type: OBJ.INLET, dir, speed: sp, temp: o.outdoor_temp, cells: 0, src: oi, exhaust: o.mode === 'exhaust' });
        wallPatch(o.wall, o.along, o.y - o.size / 2, o.size, o.size, (c) => { flags[c] = KIND.INLET | (id << 4); owner[c] = oi; objs[id - 1].cells++; });
        inletCount++;
        break;
      }
      default: void t;
    }
  });
  // Air pushed in has to get out somewhere: without a window or door, leave
  // a gap under a door in the front wall.
  const throughFlow = scen.objects.some(o => ['ceiling_vent', 'floor_vent', 'window_fan'].includes(o.type));
  if (throughFlow && !outletCount) {
    const id = addObj({ type: OBJ.OUTLET, normal: [0, 0, 1], ext: R.air_temp, cells: 0, src: -1 });
    wallPatch('front', Math.min(0.7, R.width / 2), 0, 0.85, Math.max(dx, 0.04), (c) => { flags[c] = KIND.OUTLET | (id << 4); objs[id - 1].cells++; });
    warnings.push('Air is blown in but there is no open window or door, so I added a gap under a door in the front wall for it to leave by.');
  }

  // 4. People
  geoms.forEach((g, b) => {
    const partFaces = [0, 0, 0, 0], exposed = [0, 0, 0, 0];
    const cells = [];
    for (const k of g.caps) {
      const lo = [Math.min(k.a[0], k.b[0]) - k.r, Math.min(k.a[1], k.b[1]) - k.r, Math.min(k.a[2], k.b[2]) - k.r];
      const hi = [Math.max(k.a[0], k.b[0]) + k.r, Math.max(k.a[1], k.b[1]) + k.r, Math.max(k.a[2], k.b[2]) + k.r];
      const ab = [k.b[0] - k.a[0], k.b[1] - k.a[1], k.b[2] - k.a[2]];
      const l2 = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
      const r = Math.max(k.r, dx * 0.55);
      forCells(lo, hi, (x, y, z) => {
        const v = [x - k.a[0], y - k.a[1], z - k.a[2]];
        const t = clamp((v[0] * ab[0] + v[1] * ab[1] + v[2] * ab[2]) / l2, 0, 1);
        return Math.hypot(v[0] - t * ab[0], v[1] - t * ab[1], v[2] - t * ab[2]) <= r;
      }, (c) => {
        const kd = flags[c] & 15;
        if (kd === KIND.FLUID || kd === KIND.SOLID) {
          if (kd === KIND.FLUID && (flags[c] >> 4) !== 0) return; // keep fans etc.
          flags[c] = KIND.BODY | ((b * 4 + k.part + 1) << 4); cells.push(c);
        }
      });
    }
    const near = [];
    const nb = [1, -1, nx, -nx, nx * ny, -nx * ny];
    for (const c of cells) {
      const part = ((flags[c] >> 4) - 1) & 3;
      for (const d of nb) {
        const m = c + d, km = flags[m] & 15;
        if (km === KIND.BODY && (((flags[m] >> 4) - 1) >> 2) === b) continue;
        partFaces[part]++;
        if (km === KIND.FLUID) {
          exposed[part]++;
          if (!bodyInfo[m]) { bodyInfo[m] = (part + 1) | (b << 8); near.push(m); }
          const f = (bodyInfo[m] >> 4) & 15;
          if (((bodyInfo[m] >> 8) & 3) === b) bodyInfo[m] = (bodyInfo[m] & ~0xF0) | (Math.min(15, f + 1) << 4);
        }
      }
    }
    const area = PART_AREA.map(a => a * g.scale * g.scale);
    bodies.push({
      name: persons[b].name, isYou: persons[b].isYou, person: persons[b], cells: cells.length,
      parts: PARTS.map((nm, p) => ({ name: nm, area: area[p], faces: partFaces[p], exposed: exposed[p], areaPerFace: partFaces[p] ? area[p] / partFaces[p] : 0 })),
      near,
    });
    if (!cells.length) warnings.push(`${persons[b].name} doesn't fit in the room where they are.`);
  });

  // Check the person isn't buried
  const you = bodies[0];
  if (you && you.cells) {
    const exp = you.parts.reduce((a, p) => a + p.exposed, 0), tot = you.parts.reduce((a, p) => a + p.faces, 0);
    if (exp < tot * 0.25) warnings.push('Most of your body is touching furniture, so little of it can lose heat to the air.');
  }
  return { nx, ny, nz, n, dx, flags, bodyInfo, owner, objs, bodies, warnings, inletCount, outletCount, room: R };
}
