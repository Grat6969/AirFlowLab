// 3D air, heat and smoke solver for Clip Studio (WebGPU compute).
//
// Air:   lattice Boltzmann D3Q19, regularized collision, Smagorinsky large-eddy
//        turbulence, Guo forcing. Solid objects are no-slip (bounce-back).
// Heat:  finite-volume transport of "excess heat" q = T0 * (1 - T0/T), the
//        quantity hot air conserves when it mixes at constant pressure. For
//        small differences it is simply T - T0; for hot gas (flames, balloon
//        burners) it keeps both the energy and the lift right, which the usual
//        constant-density shortcut does not.
// Smoke: a passive tracer carried by the same air.
// Surfaces give off either a fixed number of watts or sit at a fixed
// temperature, with a standard convection correlation for the heat they pass to
// the air, so the result doesn't depend on resolving millimetre boundary layers.
//
// Runs in the browser and (for tests) in Node with the `webgpu` package.

export const KIND = { FLUID: 0, SOLID: 1, INLET: 2, OUTLET: 3 };

export const NU_AIR = 1.5e-5, ALPHA_AIR = 2.1e-5, G = 9.81, CP = 1005, P_ATM = 101325, R_AIR = 287.05;
export const rhoAt = (tC) => P_ATM / (R_AIR * (tC + 273.15));

// temperature <-> conserved excess heat (kelvin-like), for ambient t0 (°C)
export function toExcess(tC, t0C) { const t0 = t0C + 273.15, t = Math.max(30, tC + 273.15); return t0 * (1 - t0 / t); }
export function toTemp(q, t0C) { const t0 = t0C + 273.15; return t0 / (1 - Math.min(q, 0.985 * t0) / t0) - 273.15; }

export const C = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 0, 1], [-1, 0, -1], [1, 0, -1], [-1, 0, 1],
  [0, 1, 1], [0, -1, -1], [0, 1, -1], [0, -1, 1]];
export const OPP = [0, 2, 1, 4, 3, 6, 5, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17];
const W = C.map((c, q) => (q === 0 ? 1 / 3 : q < 7 ? 1 / 18 : 1 / 36));
const WG = 64;
const MAT = 12, SURF = 4; // floats per table entry

const F = (v) => { const s = String(v); return /[.e]/.test(s) ? s : s + '.0'; };
const wrap = (v) => ((v >>> 0) + 'u');

// sum of terms like a*f1 - b*f2, skipping zeros
function sum(terms) {
  let s = '';
  for (const [k, name] of terms) {
    if (!k) continue;
    const m = Math.abs(k) === 1 ? name : `${F(Math.abs(k))} * ${name}`;
    s += (k < 0 ? ' - ' : s ? ' + ' : '') + m;
  }
  return s || '0.0';
}

const HEAD = (g) => /* wgsl */`
struct Params {
  tau0: f32, smag: f32, buoy: f32, velScale: f32,
  alpha0: f32, invPrt: f32, surfK: f32, tamb: f32,
  uMax: f32, every: f32, gust: f32, time: f32,
};
@group(0) @binding(0) var<uniform> P: Params;
const N = ${g.n}u; const NX = ${g.nx}u; const NXY = ${g.nx * g.ny}u;
fn cellIndex(wg: vec3u, nwg: vec3u, lid: u32) -> u32 { return (wg.y * nwg.x + wg.x) * ${WG}u + lid; }
`;

function fluidWGSL(g) {
  const off = C.map(c => c[0] + g.nx * (c[1] + g.ny * c[2]));
  const fs = C.map((_, q) => 'f' + q);
  let s = HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> fin: array<f32>;
@group(0) @binding(2) var<storage, read_write> fout: array<f32>;
@group(0) @binding(3) var<storage, read> cells: array<vec2u>;
@group(0) @binding(4) var<storage, read> mats: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> mac: array<vec4f>;
@group(0) @binding(6) var<storage, read> scal: array<vec2f>;

@compute @workgroup_size(${WG})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nwg: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = cellIndex(wg, nwg, lid);
  if (i >= N) { return; }
  let cell = cells[i];
  let kind = (cell.x >> 18u) & 7u;
  if (kind == 1u) { return; }
  var f0 = fin[i];
`;
  for (let q = 1; q < 19; q++) {
    s += `  var f${q} = fin[select(${q * g.n}u + i + ${wrap(-off[q])}, ${OPP[q] * g.n}u + i, (cell.x & ${1 << (q - 1)}u) != 0u)];\n`;
  }
  s += `  var dr = ${sum(fs.map(f => [1, f]))};\n`;
  s += `  if (!(abs(dr) < 0.35)) { dr = 0.0; ${fs.map(f => `${f} = 0.0;`).join(' ')} }\n`;
  s += '  let rho = 1.0 + dr;\n';
  for (const [a, nm] of [[0, 'jx'], [1, 'jy'], [2, 'jz']]) s += `  let ${nm} = ${sum(C.map((c, q) => [c[a], fs[q]]))};\n`;
  s += /* wgsl */`
  let j = vec3f(jx, jy, jz);
  let mi = cell.y & 0xffffu;
  var m0 = vec4f(0.0); var m1 = vec4f(0.0);
  if (mi != 0u) { m0 = mats[mi * 3u]; m1 = mats[mi * 3u + 1u]; }
  var ext = vec3f(0.0, rho * P.buoy * scal[i].x, 0.0);
  if (kind == 0u && mi != 0u) {
    // fan: drive the air along m0.xyz to speed m1.x; or a fixed push m1.y
    ext += rho * (m0.w * (m1.x - dot(j / rho, m0.xyz)) + m1.y) * m0.xyz;
  }
  var u = (j + 0.5 * ext) / rho;
  var drag = 0.0;
  if (kind == 0u && mi != 0u) { // leaves, netting: linear + quadratic drag, implicit
    drag = m1.z + m1.w * length(u);
    u = u / (1.0 + 0.5 * drag);
  }
  let um = length(u);
  if (um > P.uMax) { u *= P.uMax / um; }
  let Fv = ext - rho * drag * u;

  if (kind == 2u) { u = m0.xyz * (1.0 + m1.x * P.gust); }
  if (kind >= 2u) {
    var r = dr;
    if (kind == 3u) { r = 0.0; } else { r = clamp(dr, -0.03, 0.03); }
    let uu = 1.5 * dot(u, u);
`;
  for (let q = 0; q < 19; q++) {
    const c = C[q];
    if (q === 0) s += `    fout[i] = ${F(W[0])} * (r - (1.0 + r) * uu);\n`;
    else s += `    { let cu = 3.0 * (${sum([[c[0], 'u.x'], [c[1], 'u.y'], [c[2], 'u.z']])}); fout[${q * g.n}u + i] = ${F(W[q])} * (r + (1.0 + r) * (cu + 0.5 * cu * cu - uu)); }\n`;
  }
  s += /* wgsl */`
    mac[i] = vec4f(u, 0.0);
    return;
  }
`;
  // second moments of the stored (shifted) populations
  const m2 = (a, b) => sum(C.map((c, q) => [c[a] * c[b], fs[q]]));
  s += `  var pxx = ${m2(0, 0)} - rho * u.x * u.x + u.x * Fv.x;\n`;
  s += `  var pyy = ${m2(1, 1)} - rho * u.y * u.y + u.y * Fv.y;\n`;
  s += `  var pzz = ${m2(2, 2)} - rho * u.z * u.z + u.z * Fv.z;\n`;
  s += `  let pxy = ${m2(0, 1)} - rho * u.x * u.y + 0.5 * (u.x * Fv.y + u.y * Fv.x);\n`;
  s += `  let pxz = ${m2(0, 2)} - rho * u.x * u.z + 0.5 * (u.x * Fv.z + u.z * Fv.x);\n`;
  s += `  let pyz = ${m2(1, 2)} - rho * u.y * u.z + 0.5 * (u.y * Fv.z + u.z * Fv.y);\n`;
  s += /* wgsl */`
  // drop the trace: sound waves die out, the shear stress is untouched
  let tr = (pxx + pyy + pzz) / 3.0;
  pxx -= tr; pyy -= tr; pzz -= tr;
  let Qn = sqrt(pxx * pxx + pyy * pyy + pzz * pzz + 2.0 * (pxy * pxy + pxz * pxz + pyz * pyz));
  let tau = 0.5 * (P.tau0 + sqrt(P.tau0 * P.tau0 + P.smag * Qn / rho));
  let om = 4.5 * (1.0 - 1.0 / tau);
  let fo = 1.0 - 0.5 / tau;
  let uu = 1.5 * dot(u, u);
  let uF = 3.0 * dot(u, Fv);
  fout[i] = ${F(W[0])} * (dr - rho * uu - fo * uF);
`;
  for (let q = 1; q < 19; q++) {
    const c = C[q];
    const dotu = sum([[c[0], 'u.x'], [c[1], 'u.y'], [c[2], 'u.z']]);
    const dotF = sum([[c[0], 'Fv.x'], [c[1], 'Fv.y'], [c[2], 'Fv.z']]);
    const st = sum([[c[0] * c[0], 'pxx'], [c[1] * c[1], 'pyy'], [c[2] * c[2], 'pzz'], [2 * c[0] * c[1], 'pxy'], [2 * c[0] * c[2], 'pxz'], [2 * c[1] * c[2], 'pyz']]);
    s += `  { let cu = 3.0 * (${dotu}); let cF = ${dotF}; fout[${q * g.n}u + i] = ${F(W[q])} * (dr + rho * (cu + 0.5 * cu * cu - uu) + om * (${st}) + 1.5 * cF + fo * (3.0 * cu * cF - uF)); }\n`;
  }
  s += /* wgsl */`
  mac[i] = vec4f(u, (tau - P.tau0) / 3.0);
}
`;
  return s;
}

function scalarWGSL(g) {
  const dirs = [[1, 'x', 1, 1], [-1, 'x', 1, 2], [1, 'y', g.nx, 3], [-1, 'y', g.nx, 4], [1, 'z', g.nx * g.ny, 5], [-1, 'z', g.nx * g.ny, 6]];
  // bit (q-1) says the cell at x - c_q is solid, so the +x neighbour is bit of q=2, and so on
  const bitOf = { 1: 1, 2: 0, 3: 3, 4: 2, 5: 5, 6: 4 };
  let s = HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> sin: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> sout: array<vec2f>;
@group(0) @binding(3) var<storage, read> cells: array<vec2u>;
@group(0) @binding(4) var<storage, read> mats: array<vec4f>;
@group(0) @binding(5) var<storage, read> surfs: array<vec4f>;
@group(0) @binding(6) var<storage, read> mac: array<vec4f>;

// monotonized-central limiter: second order, makes no false hot or cold spots
fn lim(a: vec2f, b: vec2f) -> vec2f {
  let s = step(vec2f(0.0), a * b);
  let m = min(min(2.0 * abs(a), 2.0 * abs(b)), 0.5 * abs(a + b));
  return s * sign(a) * m;
}
fn tempOf(q: f32) -> f32 { return P.tamb / (1.0 - min(q, 0.985 * P.tamb) / P.tamb); }

@compute @workgroup_size(${WG})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nwg: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = cellIndex(wg, nwg, lid);
  if (i >= N) { return; }
  let cell = cells[i];
  let kind = (cell.x >> 18u) & 7u;
  if (kind == 1u) { return; }
  let mi = cell.y & 0xffffu;
  let s0 = sin[i];
  let mv = mac[i];
  if (kind == 2u) { sout[i] = mats[mi * 3u + 2u].zw; return; }
  if (kind == 3u) {
    let nrm = mats[mi * 3u].xyz; // points out of the domain
    if (dot(mv.xyz, nrm) >= 0.0) {
      let k = i32(i) - (i32(round(nrm.x)) + i32(round(nrm.y)) * i32(NX) + i32(round(nrm.z)) * i32(NXY));
      sout[i] = sin[u32(k)];
    } else { sout[i] = mats[mi * 3u + 2u].zw; }
    return;
  }
  let al = P.alpha0 + P.invPrt * mv.w;
  var d = vec2f(0.0);
  var div = 0.0;
`;
  for (const [sg, ax, off, q] of dirs) {
    const o = sg * off;
    const me = 1 << bitOf[q], back = 1 << bitOf[q % 2 ? q + 1 : q - 1];
    s += /* wgsl */`
  if ((cell.x & ${me}u) == 0u) {
    let jn = i + ${wrap(o)};
    let sj = sin[jn]; let mj = mac[jn];
    let uf = ${sg > 0 ? '' : '-'}0.5 * (mv.${ax} + mj.${ax}) * P.every;
    div += uf;
    var sf: vec2f;
    if (uf >= 0.0) {
      var sk = s0;
      if ((cell.x & ${back}u) == 0u) { sk = sin[i + ${wrap(-o)}]; }
      sf = s0 + 0.5 * (1.0 - uf) * lim(s0 - sk, sj - s0);
    } else {
      var sk = sj;
      let cj = cells[jn].x;
      if (((cj >> 18u) & 7u) == 0u && (cj & ${me}u) == 0u) { sk = sin[jn + ${wrap(o)}]; }
      sf = sj - 0.5 * (1.0 + uf) * lim(sj - s0, sk - sj);
    }
    let a = min(0.5 * (al + P.alpha0 + P.invPrt * mj.w) * P.every, 0.12);
    d -= uf * sf + a * (s0 - sj);
  }`;
  }
  s += /* wgsl */`
  // the lattice velocity is very slightly compressible: don't let that heat or cool still air
  var sn = s0 + d + s0 * div;
  let si = cell.y >> 16u;
  if (si != 0u) {
    let e = surfs[si];
    if (e.x > 0.0) { // surface at fixed temperature e.y (kelvin), e.x = faces * roughness factor
      let dT = e.y - tempOf(s0.x);
      let v = length(mv.xyz) * P.velScale;
      let h = max(1.4 * pow(max(abs(dT), 1e-4), 0.3333), 5.5 * pow(max(v, 1e-5), 0.8));
      sn.x += min(h * e.x * P.surfK, 0.3) * dT;
    }
    sn += e.zw;
  }
  if (mi != 0u) { sn += mats[mi * 3u + 2u].xy; }
  sout[i] = vec2f(clamp(sn.x, -0.6 * P.tamb, 0.985 * P.tamb), max(sn.y, 0.0));
}
`;
  return s;
}

const SLICE_WGSL = (g) => HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> mac: array<vec4f>;
@group(0) @binding(2) var<storage, read> scal: array<vec2f>;
@group(0) @binding(3) var<storage, read_write> outv: array<vec4f>;
struct Plane { w: u32, h: u32, du: u32, dv: u32, base0: u32, base1: u32, au: u32, av: u32, t: f32, p0: f32, p1: f32, p2: f32 };
@group(0) @binding(4) var<uniform> L: Plane;
@group(0) @binding(5) var<storage, read> cells: array<vec2u>;
fn solid(i: u32) -> bool { return ((cells[i].x >> 18u) & 7u) == 1u; }
@compute @workgroup_size(${WG})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nwg: vec3u, @builtin(local_invocation_index) lid: u32) {
  let k = cellIndex(wg, nwg, lid);
  if (k >= L.w * L.h) { return; }
  let o = (k % L.w) * L.du + (k / L.w) * L.dv;
  let a = L.base0 + o; let b = L.base1 + o;
  var t = L.t;
  let sa = solid(a); let sb = solid(b);
  if (sa && sb) { outv[k] = vec4f(0.0, 0.0, 0.0, -1.0); return; }
  if (sa) { t = 1.0; } if (sb) { t = 0.0; }
  let u = mix(mac[a].xyz, mac[b].xyz, t) * P.velScale;
  let s = mix(scal[a], scal[b], t);
  outv[k] = vec4f(u[L.au], u[L.av], s.x, s.y);
}
`;

const PROBE_WGSL = (g) => HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> mac: array<vec4f>;
@group(0) @binding(2) var<storage, read> scal: array<vec2f>;
@group(0) @binding(3) var<storage, read_write> outv: array<vec4f>;
@group(0) @binding(4) var<storage, read> list: array<u32>;
@group(0) @binding(5) var<uniform> cnt: vec4u;
@compute @workgroup_size(${WG})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nwg: vec3u, @builtin(local_invocation_index) lid: u32) {
  let k = cellIndex(wg, nwg, lid);
  if (k >= cnt.x) { return; }
  let i = list[k];
  outv[k] = vec4f(length(mac[i].xyz) * P.velScale, mac[i].y * P.velScale, scal[i]);
}
`;

// Push of the air on measured objects (momentum exchange at their surface).
function forceWGSL(g) {
  let s = HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> f: array<f32>;
@group(0) @binding(2) var<storage, read_write> outv: array<vec4f>;
@group(0) @binding(3) var<storage, read> list: array<vec2u>;
@group(0) @binding(4) var<uniform> cnt: vec4u;
@compute @workgroup_size(${WG})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nwg: vec3u, @builtin(local_invocation_index) lid: u32) {
  let k = cellIndex(wg, nwg, lid);
  if (k >= cnt.x) { return; }
  let i = list[k].x; let m = list[k].y;
  var p = vec3f(0.0);
`;
  for (let q = 1; q < 19; q++) {
    const c = C[q];
    s += `  if ((m & ${1 << (q - 1)}u) != 0u) { p -= 2.0 * f[${OPP[q] * g.n}u + i] * vec3f(${c.map(F).join(', ')}); }\n`;
  }
  return s + '  outv[k] = vec4f(p, 0.0);\n}\n';
}

export async function initDevice() {
  if (!globalThis.navigator?.gpu) throw new Error('This window has no WebGPU. Update Microsoft Edge (or Chrome) and your graphics driver.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No graphics card was offered to WebGPU. Update your graphics driver.');
  return openDevice(adapter);
}
export async function openDevice(adapter) {
  const L = adapter.limits;
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: L.maxStorageBufferBindingSize, maxBufferSize: L.maxBufferSize,
      maxComputeWorkgroupsPerDimension: L.maxComputeWorkgroupsPerDimension,
    },
  });
  const info = adapter.info || {};
  return {
    adapter, device, name: [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'GPU',
    maxCells: Math.floor(Math.min(Number(L.maxStorageBufferBindingSize), Number(L.maxBufferSize)) / (19 * 4)),
    software: /swiftshader|llvmpipe|basic render/i.test([info.vendor, info.architecture, info.description].join(' ')),
  };
}

// grid: { nx, ny, nz, n, dx, cells: Uint32Array(2n), mats(t) -> [...], surfs(t) -> [...], force: [{cell, links, id}], t0 }
// phys: { uChar, uLb, every, cs }
export class Flow {
  constructor(gpu, grid, phys = {}) {
    const device = this.device = gpu.device;
    this.grid = grid;
    const { n, dx } = grid;
    this.uLb = phys.uLb ?? 0.09;
    this.every = phys.every ?? 2;
    this.dt = phys.dt ?? this.uLb * dx / Math.max(phys.uChar ?? 1, 0.05);
    this.t0 = grid.t0 ?? 20;
    this.rho = rhoAt(this.t0);
    this.phys = phys;
    this.velScale = dx / this.dt;
    const S = GPUBufferUsage;
    const mk = (size, usage) => device.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage });
    this.bufs = [];
    const keep = (b) => { this.bufs.push(b); return b; };
    const ST = S.STORAGE | S.COPY_DST | S.COPY_SRC;
    this.f = [keep(mk(19 * n * 4, ST)), keep(mk(19 * n * 4, ST))];
    this.s = [keep(mk(8 * n, ST)), keep(mk(8 * n, ST))];
    this.mac = keep(mk(16 * n, ST));
    this.cells = keep(mk(8 * n, ST));
    this.paramBuf = keep(mk(48, S.UNIFORM | S.COPY_DST));
    device.queue.writeBuffer(this.cells, 0, grid.cells);
    const m = grid.mats(0), su = grid.surfs(0);
    this.matBuf = keep(mk(Math.max(1, m.length) * MAT * 4, ST));
    this.surfBuf = keep(mk(Math.max(1, su.length) * SURF * 4, ST));
    const pipe = (code) => device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code }), entryPoint: 'main' } });
    this.bg = (p, list) => device.createBindGroup({ layout: p.getBindGroupLayout(0), entries: list.map((b, k) => ({ binding: k, resource: { buffer: b } })) });
    this.pF = pipe(fluidWGSL(grid));
    this.pS = pipe(scalarWGSL(grid));
    this.pL = pipe(SLICE_WGSL(grid));
    this.pP = pipe(PROBE_WGSL(grid));
    // [f parity][s parity]
    this.bF = [0, 1].map(a => [0, 1].map(b => this.bg(this.pF, [this.paramBuf, this.f[a], this.f[1 - a], this.cells, this.matBuf, this.mac, this.s[b]])));
    this.bS = [0, 1].map(b => this.bg(this.pS, [this.paramBuf, this.s[b], this.s[1 - b], this.cells, this.matBuf, this.surfBuf, this.mac]));
    const groups = Math.ceil(n / WG), lim = Number(device.limits.maxComputeWorkgroupsPerDimension);
    this.dispatch = groups <= lim ? [groups, 1] : [lim, Math.ceil(groups / lim)];
    this.small = (count) => { const gs = Math.ceil(count / WG); return gs <= lim ? [gs, 1] : [lim, Math.ceil(gs / lim)]; };
    this.planes = new Map();
    this.reads = new Map();
    if (grid.force?.length) {
      this.pM = pipe(forceWGSL(grid));
      const L = new Uint32Array(grid.force.length * 2);
      grid.force.forEach((e, k) => { L[2 * k] = e.cell; L[2 * k + 1] = e.links; });
      this.forceList = keep(mk(L.byteLength, ST)); device.queue.writeBuffer(this.forceList, 0, L);
      this.forceOut = keep(mk(grid.force.length * 16, ST));
      this.forceCnt = keep(mk(16, S.UNIFORM | S.COPY_DST)); device.queue.writeBuffer(this.forceCnt, 0, new Uint32Array([grid.force.length, 0, 0, 0]));
      this.bM = [0, 1].map(a => this.bg(this.pM, [this.paramBuf, this.f[a], this.forceOut, this.forceList, this.forceCnt]));
    }
    this.reset();
  }

  reset() {
    // buffers start zeroed: shifted populations at rest are exactly zero
    const enc = this.device.createCommandEncoder();
    for (const b of [...this.f, ...this.s, this.mac]) enc.clearBuffer(b);
    this.device.queue.submit([enc.finish()]);
    this.cf = 0; this.cs = 0; this.time = 0; this.steps = 0; this.lastTables = -1;
    if (this.grid.init) this.device.queue.writeBuffer(this.s[0], 0, this.grid.init); // starting heat/smoke
    this.writeParams(); this.writeTables(0);
  }

  writeParams(gust = 0) {
    const { dx } = this.grid, dt = this.dt, p = this.phys;
    const nuFloor = p.nuLb ?? 1e-5;
    const nu = Math.max((p.nu ?? NU_AIR) * dt / (dx * dx), nuFloor);
    this.nuLb = nu;
    const cs = p.cs ?? 0.16, T = this.t0 + 273.15;
    const a = new Float32Array([
      0.5 + 3 * nu, 18 * Math.SQRT2 * cs * cs, (p.gravity ?? G) * (p.beta ?? 1 / T) * dt * dt / dx, this.velScale,
      (p.alpha ?? ALPHA_AIR) * dt / (dx * dx), 1 / (p.prt ?? 0.85), dt * this.every / (this.rho * CP * dx), T,
      0.3, this.every, gust, this.time,
    ]);
    this.device.queue.writeBuffer(this.paramBuf, 0, a);
  }

  // Fans, vents, heaters and smoke sources can change with time.
  writeTables(t) {
    const g = this.grid, dt = this.dt, dx = g.dx, dts = dt * this.every;
    const vs = this.velScale, heat = dts / (this.rho * CP), cap = 0.25;
    const ms = g.mats(t), M = new Float32Array(Math.max(1, ms.length) * MAT);
    ms.forEach((m, k) => {
      if (!m) return;
      const b = k * MAT;
      if (m.vel) { M[b] = m.vel[0] / vs; M[b + 1] = m.vel[1] / vs; M[b + 2] = m.vel[2] / vs; M[b + 4] = m.gust || 0; }
      else if (m.dir) {
        const l = Math.hypot(...m.dir) || 1;
        M[b] = m.dir[0] / l; M[b + 1] = m.dir[1] / l; M[b + 2] = m.dir[2] / l;
        if (m.speed != null) { M[b + 3] = m.relax ?? 0.1; M[b + 4] = Math.min(m.speed / vs, cap); }
        if (m.accel) M[b + 5] = m.accel * dt * dt / dx;
      }
      M[b + 6] = (m.dragLin || 0) * dt; M[b + 7] = (m.dragQuad || 0) * dx; // 1/s, 1/m
      M[b + 8] = (m.heat || 0) * heat; // W/m3
      M[b + 9] = (m.smoke || 0) * dts; // per second
      M[b + 10] = m.temp != null ? toExcess(m.temp, this.t0) : 0; M[b + 11] = m.conc || 0;
    });
    this.device.queue.writeBuffer(this.matBuf, 0, M);
    const ss = g.surfs(t), U = new Float32Array(Math.max(1, ss.length) * SURF);
    ss.forEach((s, k) => {
      if (!s) return;
      U[4 * k] = s.temp != null ? s.faces * (s.h ?? 1) : 0; U[4 * k + 1] = (s.temp ?? 0) + 273.15;
      U[4 * k + 2] = (s.watts || 0) / (dx * dx * dx) * heat; // watts into this cell
      U[4 * k + 3] = (s.smoke || 0) * dts;
    });
    this.device.queue.writeBuffer(this.surfBuf, 0, U);
    this.lastTables = t;
  }

  encode(count) {
    const enc = this.device.createCommandEncoder();
    const pass = enc.beginComputePass();
    for (let k = 0; k < count; k++) {
      pass.setPipeline(this.pF); pass.setBindGroup(0, this.bF[this.cf][this.cs]); pass.dispatchWorkgroups(...this.dispatch);
      this.cf ^= 1; this.steps++;
      if (this.steps % this.every === 0) {
        pass.setPipeline(this.pS); pass.setBindGroup(0, this.bS[this.cs]); pass.dispatchWorkgroups(...this.dispatch);
        this.cs ^= 1;
      }
    }
    pass.end();
    return enc;
  }

  step(count) {
    if (this.grid.dynamic) this.writeTables(this.time + 0.5 * count * this.dt);
    this.device.queue.submit([this.encode(count).finish()]);
    this.time += count * this.dt;
  }

  async read(key, src, bytes) {
    let pool = this.reads.get(key); if (!pool) this.reads.set(key, pool = []);
    const rb = pool.pop() || this.device.createBuffer({ size: bytes, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const enc = this.device.createCommandEncoder();
    src(enc, rb);
    this.device.queue.submit([enc.finish()]);
    await rb.mapAsync(GPUMapMode.READ);
    const out = new Float32Array(rb.getMappedRange(0, bytes).slice(0));
    rb.unmap(); pool.push(rb);
    return out;
  }

  // One flat cut through the air. axis: 'x' | 'y' | 'z', pos in metres.
  // Returns { w, h, data } with [u, v, excess heat, smoke] per cell (smoke -1 = inside something solid).
  // y cut: u=x, v=z.  z cut: u=x, v=y.  x cut: u=z, v=y.
  async slice(axis, pos) {
    const g = this.grid, { nx, ny, nz, dx } = g;
    const key = axis + pos.toFixed(4);
    let p = this.planes.get(key);
    if (!p) {
      const size = { x: nx, y: ny, z: nz }[axis], stride = { x: 1, y: nx, z: nx * ny }[axis];
      const c = Math.min(Math.max(pos / dx + 0.5, 1), size - 2), k0 = Math.min(Math.floor(c), size - 3), t = Math.min(1, Math.max(0, c - k0));
      const [w, h, du, dv, au, av] = axis === 'y' ? [nx - 2, nz - 2, 1, nx * ny, 0, 2] : axis === 'z' ? [nx - 2, ny - 2, 1, nx, 0, 1] : [nz - 2, ny - 2, nx * ny, nx, 2, 1];
      const first = du + dv;
      const u = new ArrayBuffer(48), U = new Uint32Array(u), Fl = new Float32Array(u);
      U.set([w, h, du, dv, k0 * stride + first, (k0 + 1) * stride + first, au, av]); Fl[8] = t;
      const ub = this.device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
      this.device.queue.writeBuffer(ub, 0, u);
      const out = this.device.createBuffer({ size: w * h * 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC });
      this.bufs.push(ub, out);
      p = { w, h, out, bg: [0, 1].map(b => this.bg(this.pL, [this.paramBuf, this.mac, this.s[b], out, ub, this.cells])) };
      this.planes.set(key, p);
    }
    const cs = this.cs;
    const data = await this.read('slice' + key, (enc, rb) => {
      const pass = enc.beginComputePass(); pass.setPipeline(this.pL); pass.setBindGroup(0, p.bg[cs]); pass.dispatchWorkgroups(...this.small(p.w * p.h)); pass.end();
      enc.copyBufferToBuffer(p.out, 0, rb, 0, p.w * p.h * 16);
    }, p.w * p.h * 16);
    return { w: p.w, h: p.h, data, time: this.time };
  }

  // Register the cells to watch: [{ name, cells: [...] }]; read them all with probe().
  watch(groups) {
    const list = [], slices = {};
    for (const gr of groups) { const s = list.length; for (const c of gr.cells) list.push(c); slices[gr.name] = [s, list.length]; }
    if (!list.length) list.push(0);
    const d = this.device, S = GPUBufferUsage;
    const lb = d.createBuffer({ size: Math.max(16, list.length * 4 + 12 & ~15), usage: S.STORAGE | S.COPY_DST });
    d.queue.writeBuffer(lb, 0, new Uint32Array(list));
    const out = d.createBuffer({ size: list.length * 16, usage: S.STORAGE | S.COPY_SRC });
    const ub = d.createBuffer({ size: 16, usage: S.UNIFORM | S.COPY_DST }); d.queue.writeBuffer(ub, 0, new Uint32Array([list.length, 0, 0, 0]));
    this.bufs.push(lb, out, ub);
    this.probes = { count: list.length, slices, out, bg: [0, 1].map(b => this.bg(this.pP, [this.paramBuf, this.mac, this.s[b], out, lb, ub])) };
  }

  // -> { name: { speed, up, temp, smoke, max } } averages over each watched group
  async probe() {
    const p = this.probes; if (!p) return {};
    const cs = this.cs;
    const data = await this.read('probe', (enc, rb) => {
      const pass = enc.beginComputePass(); pass.setPipeline(this.pP); pass.setBindGroup(0, p.bg[cs]); pass.dispatchWorkgroups(...this.small(p.count)); pass.end();
      enc.copyBufferToBuffer(p.out, 0, rb, 0, p.count * 16);
    }, p.count * 16);
    const out = {};
    for (const [name, [a, b]] of Object.entries(p.slices)) {
      let sp = 0, up = 0, q = 0, c = 0, mx = 0, tm = 0, tx = -1e9, tn = 1e9; const n = Math.max(1, b - a);
      for (let k = a; k < b; k++) {
        const v = data[4 * k], T = toTemp(data[4 * k + 2], this.t0);
        sp += v; up += data[4 * k + 1]; q += data[4 * k + 2]; c += data[4 * k + 3]; tm += T;
        if (v > mx) mx = v; if (T > tx) tx = T; if (T < tn) tn = T;
      }
      out[name] = { speed: sp / n, up: up / n, temp: tm / n, excess: q / n, smoke: c / n, maxSpeed: mx, maxTemp: tx, minTemp: tn, cells: b - a };
    }
    return out;
  }

  // -> { id: [fx, fy, fz] } in newtons
  async forces() {
    if (!this.pM) return {};
    const cf = this.cf, list = this.grid.force;
    const data = await this.read('force', (enc, rb) => {
      const pass = enc.beginComputePass(); pass.setPipeline(this.pM); pass.setBindGroup(0, this.bM[cf]); pass.dispatchWorkgroups(...this.small(list.length)); pass.end();
      enc.copyBufferToBuffer(this.forceOut, 0, rb, 0, list.length * 16);
    }, list.length * 16);
    const k2 = this.rho * this.grid.dx ** 4 / this.dt ** 2, out = {};
    for (let k = 0; k < list.length; k++) { const o = out[list[k].id] ||= [0, 0, 0]; o[0] += data[4 * k]; o[1] += data[4 * k + 1]; o[2] += data[4 * k + 2]; }
    for (const o of Object.values(out)) { o[0] *= k2; o[1] *= k2; o[2] *= k2; }
    return out;
  }

  async wait() { await this.device.queue.onSubmittedWorkDone(); }
  destroy() {
    this.dead = true;
    for (const b of this.bufs) b.destroy();
    for (const p of this.reads.values()) for (const b of p) b.destroy();
  }
}
