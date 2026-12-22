// 3D view: room outline, furniture/people/fans as voxels, colour slices
// through the air, and particles carried by the flow.

import { KIND, OBJ } from './scenario.js';

const TURBO = /* wgsl */`
fn turbo(x0: f32) -> vec3f {
  let x = clamp(x0, 0.0, 1.0);
  let r = 0.1357 + x * (4.5974 - x * (42.3277 - x * (130.5887 - x * (150.5666 - x * 58.1375))));
  let g = 0.0914 + x * (2.1856 + x * (4.8052 - x * (14.0195 - x * (4.2109 + x * 2.7747))));
  let b = 0.1067 + x * (12.5925 - x * (60.1097 - x * (109.0745 - x * (88.5066 - x * 26.8183))));
  return clamp(vec3f(r, g, b), vec3f(0.0), vec3f(1.0));
}
fn coolwarm(x0: f32) -> vec3f {
  let x = clamp(x0, 0.0, 1.0);
  let c0 = vec3f(0.23, 0.30, 0.75); let c1 = vec3f(0.87, 0.87, 0.87); let c2 = vec3f(0.71, 0.02, 0.15);
  if (x < 0.5) { return mix(c0, c1, x * 2.0); }
  return mix(c1, c2, x * 2.0 - 1.0);
}
`;

const VIEW = /* wgsl */`
struct View {
  vp: mat4x4f,
  eye: vec4f,
  dims: vec4u,       // nx, ny, nz, n
  grid: vec4f,       // dx, velScale, mode (0 speed, 1 temperature), opacity
  range: vec4f,      // speedMax, tMin, tMax, steps this frame
  misc: vec4f,       // frame, particle trail, particle count, how solid particles are (1 = as drawn)
};
@group(0) @binding(0) var<uniform> V: View;
`;

const VOXEL = VIEW + /* wgsl */`
struct VOut { @builtin(position) pos: vec4f, @location(0) col: vec4f, @location(1) nrm: vec3f };
@vertex fn vs(@builtin(vertex_index) vi: u32, @location(0) c: vec3f, @location(1) col: u32) -> VOut {
  var P = array<vec3f, 8>(vec3f(-1,-1,-1), vec3f(1,-1,-1), vec3f(1,1,-1), vec3f(-1,1,-1), vec3f(-1,-1,1), vec3f(1,-1,1), vec3f(1,1,1), vec3f(-1,1,1));
  var I = array<u32, 36>(0u,2u,1u, 0u,3u,2u, 4u,5u,6u, 4u,6u,7u, 0u,1u,5u, 0u,5u,4u, 3u,7u,6u, 3u,6u,2u, 0u,4u,7u, 0u,7u,3u, 1u,2u,6u, 1u,6u,5u);
  var N = array<vec3f, 6>(vec3f(0,0,-1), vec3f(0,0,1), vec3f(0,-1,0), vec3f(0,1,0), vec3f(-1,0,0), vec3f(1,0,0));
  let p = P[I[vi]] * 0.5 * V.grid.x + c;
  var o: VOut;
  o.pos = V.vp * vec4f(p, 1.0);
  o.col = unpack4x8unorm(col);
  o.nrm = N[vi / 6u];
  return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4f {
  let l = normalize(vec3f(0.4, 0.9, 0.25));
  let d = 0.55 + 0.45 * max(dot(i.nrm, l), 0.0) + 0.1 * i.nrm.z;
  return vec4f(i.col.rgb * d, 1.0);
}
`;

const LINES = VIEW + /* wgsl */`
struct LOut { @builtin(position) pos: vec4f, @location(0) col: vec4f };
@vertex fn vs(@location(0) p: vec3f, @location(1) col: vec4f) -> LOut {
  var o: LOut; o.pos = V.vp * vec4f(p, 1.0); o.col = col; return o;
}
@fragment fn fs(i: LOut) -> @location(0) vec4f { return i.col; }
`;

const SLICE = VIEW + TURBO + /* wgsl */`
@group(0) @binding(1) var<storage, read> mac: array<vec4f>;
@group(0) @binding(2) var<storage, read> flags: array<u32>;
struct SOut { @builtin(position) pos: vec4f, @location(0) w: vec3f };
@vertex fn vs(@location(0) p: vec3f) -> SOut { var o: SOut; o.pos = V.vp * vec4f(p, 1.0); o.w = p; return o; }
@fragment fn fs(i: SOut) -> @location(0) vec4f {
  let c = vec3i(floor(i.w / V.grid.x)) + vec3i(1);
  let d = vec3i(V.dims.xyz);
  if (any(c < vec3i(1)) || any(c > d - vec3i(2))) { discard; }
  let idx = u32(c.x + d.x * (c.y + d.y * c.z));
  let k = flags[idx] & 15u;
  if (k == 1u || k == 2u || k == 3u) { discard; }
  let a = mac[2u * idx]; let b = mac[2u * idx + 1u];
  var col: vec3f;
  if (V.grid.z < 0.5) { col = turbo(length(a.xyz) * V.grid.y / V.range.x); }
  else { col = coolwarm((b.x - V.range.y) / max(V.range.z - V.range.y, 0.01)); }
  return vec4f(col * V.grid.w, V.grid.w);
}
`;

const PART_STEP = VIEW + /* wgsl */`
@group(0) @binding(1) var<storage, read> mac: array<vec4f>;
@group(0) @binding(2) var<storage, read> flags: array<u32>;
@group(0) @binding(3) var<storage, read_write> parts: array<vec4f>;
@group(0) @binding(4) var<storage, read> spawn: array<u32>;
fn hash(a: u32) -> u32 { var x = a; x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
fn rnd(a: u32) -> f32 { return f32(hash(a) & 0xffffffu) / 16777216.0; }
fn cellAt(p: vec3f) -> i32 {
  let c = vec3i(floor(p)); let d = vec3i(V.dims.xyz);
  if (any(c < vec3i(0)) || any(c >= d)) { return -1; }
  return c.x + d.x * (c.y + d.y * c.z);
}
fn velAt(p: vec3f) -> vec3f {
  let q = p - vec3f(0.5); let b = vec3i(floor(q)); let f = q - vec3f(b); let d = vec3i(V.dims.xyz);
  var u = vec3f(0.0);
  for (var k = 0; k < 8; k++) {
    let o = vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1);
    let c = clamp(b + o, vec3i(0), d - vec3i(1));
    let w = select(1.0 - f.x, f.x, o.x == 1) * select(1.0 - f.y, f.y, o.y == 1) * select(1.0 - f.z, f.z, o.z == 1);
    u += w * mac[2u * u32(c.x + d.x * (c.y + d.y * c.z))].xyz;
  }
  return u;
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) gid: vec3u) {
  let id = gid.x;
  if (f32(id) >= V.misc.z) { return; }
  var p = parts[2u * id];
  let frame = u32(V.misc.x);
  var u = velAt(p.xyz);
  let steps = V.range.w;
  var dp = u * steps;
  let ml = length(dp);
  if (ml > 2.5) { dp *= 2.5 / ml; }
  p = vec4f(p.xyz + dp, p.w + 1.0);
  let c = cellAt(p.xyz);
  var dead = c < 0 || p.w > 240.0 + 120.0 * rnd(id * 7u + frame);
  if (!dead) { let k = flags[u32(c)] & 15u; dead = k >= 1u && k <= 3u; }
  if (dead) {
    let ns = arrayLength(&spawn);
    let s = spawn[hash(id * 2654435761u + frame * 97u) % ns];
    let d = V.dims;
    let cc = vec3f(f32(s % d.x), f32((s / d.x) % d.y), f32(s / (d.x * d.y)));
    p = vec4f(cc + vec3f(rnd(id + frame * 13u), rnd(id * 3u + frame), rnd(id * 5u + frame * 7u)), 0.0);
    u = velAt(p.xyz);
  }
  parts[2u * id] = p;
  parts[2u * id + 1u] = vec4f(u, length(u) * V.grid.y);
}
`;

const PART_DRAW = VIEW + TURBO + /* wgsl */`
@group(0) @binding(1) var<storage, read> parts: array<vec4f>;
@group(0) @binding(2) var<storage, read> mac: array<vec4f>;
struct POut { @builtin(position) pos: vec4f, @location(0) col: vec4f };
@vertex fn vs(@builtin(vertex_index) vi: u32) -> POut {
  let id = vi / 2u; let end = vi % 2u;
  let p = parts[2u * id]; let v = parts[2u * id + 1u];
  var cp = p.xyz;
  // streak: a short tail behind the particle, longer when it moves faster
  let tail = v.xyz * V.misc.y;
  let tl = length(tail);
  var t = tail; if (tl > 6.0) { t *= 6.0 / tl; }
  if (end == 0u) { cp -= t + normalize(v.xyz + vec3f(1e-6)) * 0.15; }
  let w = (cp - vec3f(1.0)) * V.grid.x;
  var o: POut;
  o.pos = V.vp * vec4f(w, 1.0);
  var col: vec3f;
  if (V.grid.z < 0.5) { col = turbo(v.w / V.range.x); }
  else {
    let d = V.dims; let c = vec3u(clamp(vec3i(floor(p.xyz)), vec3i(0), vec3i(d.xyz) - vec3i(1)));
    let T = mac[2u * (c.x + d.x * (c.y + d.y * c.z)) + 1u].x;
    col = coolwarm((T - V.range.y) / max(V.range.z - V.range.y, 0.01));
  }
  let fade = min(p.w / 20.0, 1.0);
  let a = select(0.15, 0.9, end == 1u) * fade;
  o.col = vec4f(col, 1.0 - pow(1.0 - a, V.misc.w));
  return o;
}
@fragment fn fs(i: POut) -> @location(0) vec4f { return vec4f(i.col.rgb * i.col.a, i.col.a); }
`;

// ---------- small matrix helpers ----------
function persp(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, far * nf, -1, 0, 0, far * near * nf, 0];
}
function lookAt(e, c, up) {
  let z = [e[0] - c[0], e[1] - c[1], e[2] - c[2]]; const zl = Math.hypot(...z); z = z.map(v => v / zl);
  let x = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]]; const xl = Math.hypot(...x); x = x.map(v => v / xl);
  const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
    -(x[0] * e[0] + x[1] * e[1] + x[2] * e[2]), -(y[0] * e[0] + y[1] * e[1] + y[2] * e[2]), -(z[0] * e[0] + z[1] * e[1] + z[2] * e[2]), 1];
}
function mul(a, b) { // column-major 4x4: a * b
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

const FOV = 0.8;
const rgba = (r, g, b, a = 255) => (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
const KIND_COL = { bed: [104, 118, 168], desk: [140, 104, 72], dresser: [130, 96, 70], couch: [96, 120, 110], wardrobe: [120, 90, 66], nightstand: [140, 108, 80], other: [130, 130, 136] };
const PART_COL = [[232, 186, 156], [214, 164, 134], [224, 176, 146], [204, 154, 126]];

export const MAX_DOTS = 100000, DOTS = 40000, SOLID = 0.6; // most particles there can be; how many and how solid unless someone says otherwise

export class View {
  constructor(gpu, canvas) {
    this.device = gpu.device; this.canvas = canvas;
    this.ctx = canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.ctx.configure({ device: this.device, format: this.format, alphaMode: 'opaque' });
    this.cam = { yaw: -0.75, pitch: 0.55, dist: 7, target: [2, 1, 2] };
    this.opts = { mode: 'speed', speedMax: 1.5, tMin: 20, tMax: 32, slices: { x: null, y: 1.0, z: null }, sliceOpacity: 0.75, dots: DOTS, solid: SOLID, trail: 6 };
    this.frame = 0;
    const d = this.device;
    this.viewBuf = d.createBuffer({ size: 176, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const mod = (c) => d.createShaderModule({ code: c });
    const depth = { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' };
    const blend = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
    this.voxPipe = d.createRenderPipeline({
      layout: 'auto',
      vertex: { module: mod(VOXEL), entryPoint: 'vs', buffers: [{ arrayStride: 16, stepMode: 'instance', attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'uint32' }] }] },
      fragment: { module: mod(VOXEL), entryPoint: 'fs', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' }, depthStencil: depth,
    });
    this.linePipe = d.createRenderPipeline({
      layout: 'auto',
      vertex: { module: mod(LINES), entryPoint: 'vs', buffers: [{ arrayStride: 28, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x4' }] }] },
      fragment: { module: mod(LINES), entryPoint: 'fs', targets: [{ format: this.format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
      primitive: { topology: 'line-list' }, depthStencil: { ...depth, depthWriteEnabled: false },
    });
    this.slicePipe = d.createRenderPipeline({
      layout: 'auto',
      vertex: { module: mod(SLICE), entryPoint: 'vs', buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
      fragment: { module: mod(SLICE), entryPoint: 'fs', targets: [{ format: this.format, blend }] },
      primitive: { topology: 'triangle-list' }, depthStencil: { ...depth, depthWriteEnabled: false },
    });
    this.partStep = d.createComputePipeline({ layout: 'auto', compute: { module: mod(PART_STEP), entryPoint: 'main' } });
    this.partPipe = d.createRenderPipeline({
      layout: 'auto',
      vertex: { module: mod(PART_DRAW), entryPoint: 'vs' },
      fragment: { module: mod(PART_DRAW), entryPoint: 'fs', targets: [{ format: this.format, blend }] },
      primitive: { topology: 'line-list' }, depthStencil: { ...depth, depthWriteEnabled: false },
    });
    this.sliceBuf = d.createBuffer({ size: 3 * 6 * 12, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  }

  // Attach to a solver's grid and buffers.
  attach(solver, scen) {
    const d = this.device; const g = solver.grid; this.solver = solver; this.grid = g; this.scen = scen;
    const { nx, ny, nz, dx, flags, owner } = g;
    const R = scen.room;
    this.cam.target = [R.width / 2, R.height * 0.35, R.depth / 2];
    if (!this.camSet) { this.cam.dist = Math.max(R.width, R.depth, R.height) * 1.6; this.camSet = true; }
    // surface voxels of everything solid or special. The fifth number says whose they are: 1 + the thing's place in the list, -1 - which person
    const inst = []; const people = scen.objects.map((o, i) => [o, i]).filter(([o]) => o.type === 'person').map(([, i]) => i);
    this.ids = scen.objects.map(o => o.id); this.tagOf = (id) => (id === '__you' ? -1 : people.includes(this.ids.indexOf(id)) ? -2 - people.indexOf(this.ids.indexOf(id)) : 1 + this.ids.indexOf(id));
    const idx = (i, j, k) => i + nx * (j + ny * k);
    const objOf = (c) => (flags[c] >> 4);
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const c = idx(i, j, k), kd = flags[c] & 15, ob = objOf(c);
      let col = null;
      if (kd === KIND.SOLID) {
        const o = owner[c] >= 0 ? scen.objects[owner[c]] : null;
        const kc = o?.type === 'box' ? KIND_COL[o.kind] || KIND_COL.other : (o ? [200, 204, 212] : [90, 90, 100]);
        col = kc;
      } else if (kd === KIND.BODY) {
        const b = ((ob - 1) >> 2), p = (ob - 1) & 3;
        col = b === 0 ? PART_COL[p] : PART_COL[p].map(v => v * 0.85 + 20);
      } else if (kd === KIND.INLET) col = [60, 200, 230];
      else if (kd === KIND.OUTLET) col = [90, 200, 120];
      else if (kd === KIND.FLUID && ob) {
        const t = g.objs[ob - 1].type;
        if (t === OBJ.FAN) col = [70, 110, 220]; else if (t === OBJ.HEATER) col = [230, 120, 50];
      }
      if (!col) continue;
      // only if a neighbour is plain air (surface)
      let surface = false;
      for (const nb of [1, -1, nx, -nx, nx * ny, -nx * ny]) {
        const m = c + nb, km = flags[m] & 15;
        if ((km === KIND.FLUID && !(flags[m] >> 4 && kd === KIND.FLUID)) || km === KIND.WALL) { surface = true; break; }
      }
      if (!surface && kd !== KIND.FLUID) continue;
      inst.push([(i - 0.5) * dx, (j - 0.5) * dx, (k - 0.5) * dx, rgba(col[0], col[1], col[2]), kd === KIND.BODY ? -1 - ((ob - 1) >> 2) : owner[c] + 1]);
    }
    // inlets and outlets on the walls themselves
    for (let c = 0; c < g.n; c++) {
      const kd = flags[c] & 15; if (kd !== KIND.INLET && kd !== KIND.OUTLET) continue;
      const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny));
      if (i > 0 && j > 0 && k > 0 && i < nx - 1 && j < ny - 1 && k < nz - 1) continue;
      const col = kd === KIND.INLET ? [60, 200, 230] : [90, 200, 120];
      inst.push([(i - 0.5) * dx, (j - 0.5) * dx, (k - 0.5) * dx, rgba(...col), owner[c] + 1]);
    }
    this.voxBuf?.destroy();
    this.voxBuf = d.createBuffer({ size: Math.max(1, inst.length) * 16, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.voxCount = inst.length; this.inst = inst; this.held = null; this.writeVoxels(inst);
    // room lines
    const L = [];
    const line = (a, b, c) => L.push(...a, ...c, ...b, ...c);
    const W = R.width, H = R.height, D = R.depth;
    const edge = [0.75, 0.8, 0.9, 0.5], grid = [0.6, 0.65, 0.75, 0.16];
    for (let x = 0; x <= W + 1e-6; x += 0.5) line([x, 0, 0], [x, 0, D], grid);
    for (let z = 0; z <= D + 1e-6; z += 0.5) line([0, 0, z], [W, 0, z], grid);
    const P = [[0, 0, 0], [W, 0, 0], [W, 0, D], [0, 0, D], [0, H, 0], [W, H, 0], [W, H, D], [0, H, D]];
    for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) line(P[a], P[b], edge);
    this.lineData = new Float32Array(L);
    this.lineBuf?.destroy();
    this.lineBuf = d.createBuffer({ size: this.lineData.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(this.lineBuf, 0, this.lineData); this.lineCount = L.length / 7;
    // particles
    const spawn = new Uint32Array(Math.min(solver.fluidCells.length, 400000));
    const st = solver.fluidCells.length / spawn.length;
    for (let k = 0; k < spawn.length; k++) spawn[k] = solver.fluidCells[Math.floor(k * st + Math.random() * st) % solver.fluidCells.length];
    this.spawnBuf?.destroy(); this.partBuf?.destroy();
    this.spawnBuf = d.createBuffer({ size: spawn.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(this.spawnBuf, 0, spawn);
    const np = MAX_DOTS;
    const pd = new Float32Array(np * 8);
    for (let k = 0; k < np; k++) {
      const s = spawn[Math.floor(Math.random() * spawn.length)];
      pd[8 * k] = s % nx + Math.random(); pd[8 * k + 1] = Math.floor(s / nx) % ny + Math.random(); pd[8 * k + 2] = Math.floor(s / (nx * ny)) + Math.random(); pd[8 * k + 3] = Math.random() * 200;
    }
    this.partBuf = d.createBuffer({ size: pd.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    d.queue.writeBuffer(this.partBuf, 0, pd);
    const bg = (pipe, bufs) => d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: bufs.map((b, k) => ({ binding: k, resource: { buffer: b } })) });
    this.sliceBG = bg(this.slicePipe, [this.viewBuf, solver.mac, solver.flags]);
    this.stepBG = bg(this.partStep, [this.viewBuf, solver.mac, solver.flags, this.partBuf, this.spawnBuf]);
    this.partBG = bg(this.partPipe, [this.viewBuf, this.partBuf, solver.mac]);
    this.voxBG = d.createBindGroup({ layout: this.voxPipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.viewBuf } }] });
    this.lineBG = d.createBindGroup({ layout: this.linePipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: this.viewBuf } }] });
  }

  // ---------- a thing that is being dragged: its blocks go along, the air follows once it is let go ----------
  writeVoxels(list, at = 0) {
    if (!list.length) return; const ib = new ArrayBuffer(list.length * 16), f = new Float32Array(ib), u = new Uint32Array(ib);
    list.forEach((v, k) => { f[4 * k] = v[0]; f[4 * k + 1] = v[1]; f[4 * k + 2] = v[2]; u[4 * k + 3] = v[3]; }); this.device.queue.writeBuffer(this.voxBuf, at * 16, ib);
  }
  // from, to: where its middle was and is now [x, y, z]; turn: degrees it was turned by
  carry(id, from, to, turn = 0) {
    if (!this.inst) return; const tag = this.tagOf(id); if (this.held?.tag !== tag) { const rest = this.inst.filter(v => v[4] !== tag), mine = this.inst.filter(v => v[4] === tag); this.held = { tag, mine, at: rest.length }; this.writeVoxels(rest); }
    const a = turn * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); this.writeVoxels(this.held.mine.map(v => { const x = v[0] - from[0], z = v[2] - from[2]; return [to[0] + c * x + s * z, v[1] - from[1] + to[1], to[2] - s * x + c * z, v[3]]; }), this.held.at);
  }
  putBack() { if (this.held) { this.held = null; this.writeVoxels(this.inst); } }

  sliceQuads() {
    const R = this.scen.room, s = this.opts.slices, v = [];
    const q = (a, b, c, d) => v.push(...a, ...b, ...c, ...a, ...c, ...d);
    if (s.x != null) { const x = Math.min(Math.max(s.x, 0.01), R.width - 0.01); q([x, 0, 0], [x, R.height, 0], [x, R.height, R.depth], [x, 0, R.depth]); }
    if (s.y != null) { const y = Math.min(Math.max(s.y, 0.01), R.height - 0.01); q([0, y, 0], [R.width, y, 0], [R.width, y, R.depth], [0, y, R.depth]); }
    if (s.z != null) { const z = Math.min(Math.max(s.z, 0.01), R.depth - 0.01); q([0, 0, z], [R.width, 0, z], [R.width, R.height, z], [0, R.height, z]); }
    return new Float32Array(v);
  }

  eye() {
    const c = this.cam, t = c.target;
    return [t[0] + c.dist * Math.cos(c.pitch) * Math.sin(c.yaw), t[1] + c.dist * Math.sin(c.pitch), t[2] + c.dist * Math.cos(c.pitch) * Math.cos(c.yaw)];
  }

  // What the camera sees: screen place [x, y] (CSS pixels) of a point in the room, null behind the camera; and back: the line of sight through a pixel
  camera(w, h) { const e = this.eye(); return { e, vp: mul(persp(FOV, w / h, 0.05, 100), lookAt(e, this.cam.target, [0, 1, 0])) }; }
  project(p) { const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight; if (!cw || !ch) return null; const m = this.camera(cw, ch).vp, q = [0, 1, 3].map(r => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]); return q[2] > 0.02 ? [(q[0] / q[2] + 1) / 2 * cw, (1 - q[1] / q[2]) / 2 * ch] : null; }
  ray(x, y) {
    const cw = this.canvas.clientWidth, ch = this.canvas.clientHeight, o = this.eye(), t = this.cam.target, unit = (v) => { const l = Math.hypot(...v) || 1; return v.map(q => q / l); }, cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const f = unit(t.map((v, a) => v - o[a])), r = unit(cross(f, [0, 1, 0])), u = cross(r, f), k = Math.tan(FOV / 2), sx = (2 * x / cw - 1) * k * cw / ch, sy = (1 - 2 * y / ch) * k; return { o, d: unit(f.map((v, a) => v + r[a] * sx + u[a] * sy)), f };
  }

  draw(stepsThisFrame, target = null) {
    if (!this.solver) return;
    const d = this.device, cv = this.canvas;
    const w = target ? target.width : Math.max(1, Math.floor(cv.clientWidth * devicePixelRatio));
    const h = target ? target.height : Math.max(1, Math.floor(cv.clientHeight * devicePixelRatio));
    if (!target && (cv.width !== w || cv.height !== h)) { cv.width = w; cv.height = h; }
    if (!this.depthTex || this.depthTex.width !== w || this.depthTex.height !== h) {
      this.depthTex?.destroy();
      this.depthTex = d.createTexture({ size: [w, h], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT });
    }
    const { e, vp } = this.camera(w, h);
    const buf = new ArrayBuffer(176); const f = new Float32Array(buf), u = new Uint32Array(buf);
    f.set(vp, 0); f.set([...e, 1], 16);
    const g = this.grid;
    u.set([g.nx, g.ny, g.nz, g.n], 20);
    const o = this.opts;
    f.set([g.dx, this.solver.velScale, o.mode === 'speed' ? 0 : 1, o.sliceOpacity], 24);
    f.set([o.speedMax, o.tMin, o.tMax, stepsThisFrame], 28);
    const dots = Math.min(MAX_DOTS, Math.max(0, Math.round(o.dots)));
    f.set([this.frame++, o.trail, dots, Math.min(40, o.solid / Math.max(1 - o.solid, 1e-3) * (1 - SOLID) / SOLID)], 32);
    d.queue.writeBuffer(this.viewBuf, 0, buf);
    const sq = this.sliceQuads();
    if (sq.length) d.queue.writeBuffer(this.sliceBuf, 0, sq);
    const enc = d.createCommandEncoder();
    if (dots) {
      const cp = enc.beginComputePass();
      cp.setPipeline(this.partStep); cp.setBindGroup(0, this.stepBG); cp.dispatchWorkgroups(Math.ceil(dots / 64));
      cp.end();
    }
    const pass = enc.beginRenderPass({
      colorAttachments: [{ view: (target || this.ctx.getCurrentTexture()).createView(), clearValue: { r: 0.075, g: 0.085, b: 0.11, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: this.depthTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    if (this.voxCount) { pass.setPipeline(this.voxPipe); pass.setBindGroup(0, this.voxBG); pass.setVertexBuffer(0, this.voxBuf); pass.draw(36, this.voxCount); }
    pass.setPipeline(this.linePipe); pass.setBindGroup(0, this.lineBG); pass.setVertexBuffer(0, this.lineBuf); pass.draw(this.lineCount);
    if (sq.length) { pass.setPipeline(this.slicePipe); pass.setBindGroup(0, this.sliceBG); pass.setVertexBuffer(0, this.sliceBuf); pass.draw(sq.length / 3); }
    if (dots && o.solid > 0) { pass.setPipeline(this.partPipe); pass.setBindGroup(0, this.partBG); pass.draw(dots * 2); }
    pass.end();
    d.queue.submit([enc.finish()]);
  }

  // Render one frame off screen and return it as a PNG blob (for "Save image").
  async capture(width, height) {
    const d = this.device;
    const w = width || Math.max(1, Math.floor(this.canvas.clientWidth * devicePixelRatio));
    const h = height || Math.max(1, Math.floor(this.canvas.clientHeight * devicePixelRatio));
    const tex = d.createTexture({ size: [w, h], format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    this.draw(0, tex);
    const bpr = Math.ceil(w * 4 / 256) * 256;
    const buf = d.createBuffer({ size: bpr * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = d.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: bpr }, [w, h]);
    d.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buf.getMappedRange());
    const img = new ImageData(w, h);
    const bgra = this.format.startsWith('bgra');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * bpr + x * 4, o = (y * w + x) * 4;
      img.data[o] = src[i + (bgra ? 2 : 0)]; img.data[o + 1] = src[i + 1]; img.data[o + 2] = src[i + (bgra ? 0 : 2)]; img.data[o + 3] = 255;
    }
    buf.unmap(); buf.destroy(); tex.destroy();
    const c = new OffscreenCanvas(w, h); c.getContext('2d').putImageData(img, 0, 0);
    return c.convertToBlob({ type: 'image/png' });
  }

  // mouse / touch orbit, wheel zoom, right-drag pan
  bindControls() {
    const cv = this.canvas; let drag = null; const pts = new Map();
    cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); drag = { x: e.clientX, y: e.clientY, b: e.button, pinch: null }; });
    cv.addEventListener('pointermove', (e) => {
      if (!drag || !pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) {
        const [a, b] = [...pts.values()]; const dd = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (drag.pinch) this.cam.dist = Math.min(40, Math.max(0.8, this.cam.dist * drag.pinch / dd));
        drag.pinch = dd; return;
      }
      const dxp = e.clientX - drag.x, dyp = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (drag.b === 2 || e.shiftKey) {
        const s = this.cam.dist * 0.0015, cy = Math.cos(this.cam.yaw), sy = Math.sin(this.cam.yaw);
        this.cam.target[0] -= (dxp * cy) * s; this.cam.target[2] -= (-dxp * sy) * s; this.cam.target[1] += dyp * s;
      } else {
        this.cam.yaw -= dxp * 0.006; this.cam.pitch = Math.min(1.5, Math.max(-0.2, this.cam.pitch + dyp * 0.006));
      }
    });
    const up = (e) => { pts.delete(e.pointerId); if (!pts.size) drag = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('wheel', (e) => { e.preventDefault(); this.cam.dist = Math.min(40, Math.max(0.8, this.cam.dist * Math.exp(e.deltaY * 0.001))); }, { passive: false });
  }

  setView(name) {
    const R = this.scen.room, m = Math.max(R.width, R.depth);
    const v = { top: [0, 1.45, m * 1.5], front: [0, 0.15, m * 1.4], side: [Math.PI / 2, 0.15, m * 1.4], corner: [-0.75, 0.55, m * 1.6] }[name];
    if (v) { this.cam.yaw = v[0]; this.cam.pitch = v[1]; this.cam.dist = v[2]; this.cam.target = [R.width / 2, R.height * 0.35, R.depth / 2]; }
  }

  destroy() { for (const b of [this.voxBuf, this.lineBuf, this.spawnBuf, this.partBuf]) b?.destroy(); this.solver = null; }
}
