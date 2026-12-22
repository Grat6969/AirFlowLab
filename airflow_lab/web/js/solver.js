// GPU air and heat solver (WebGPU).
//
// Air: lattice Boltzmann D3Q19, regularized collision with a Smagorinsky
// large-eddy turbulence model, Guo forcing for buoyancy and fans.
// Heat: finite-volume advection-diffusion (MUSCL, minmod) carried by the air,
// with turbulent diffusivity from the same eddy viscosity (turbulent Prandtl 0.85).
// Walls are no-slip and held at the wall temperature; furniture is no-slip and
// insulating. People lose heat to the air cells next to their skin using
// ISO 7730 / ASHRAE convection coefficients from the local air speed, so a
// coarse grid still gets realistic heat loss.

import { KIND, OBJ, OBJ_STRIDE, dirFrom } from './scenario.js';

const NU_AIR = 1.5e-5, ALPHA_AIR = 2.2e-5, RHO_CP = 1.2 * 1005;
const U_LB_MAX = 0.07; // fastest air in lattice units (keeps Mach number low)
const WG = 64;
export const MAX_SPOTS = 12, SPOT_CELLS = 125; // places where the air is measured, and air cells looked at for each

const COMMON = /* wgsl */`
struct Params {
  nx: u32, ny: u32, nz: u32, n: u32,
  tau0: f32, smag: f32, gBeta: f32, tRef: f32,
  tauG0: f32, invPrt4: f32, velScale: f32, heatK: f32,
  tWall: f32, hr: f32, fanRelax: f32, uMax: f32,
  tMin: f32, tMax: f32, time: f32, pad: f32,
};
@group(0) @binding(0) var<uniform> P: Params;
fn cellIndex(wg: vec3u, nwg: vec3u, lid: u32) -> u32 { return (wg.y * nwg.x + wg.x) * ${WG}u + lid; }
`;

const FLUID = COMMON + /* wgsl */`
@group(0) @binding(1) var<storage, read> fin: array<f32>;
@group(0) @binding(2) var<storage, read_write> fout: array<f32>;
@group(0) @binding(3) var<storage, read> flags: array<u32>;
@group(0) @binding(4) var<storage, read> objs: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> mac: array<vec4f>;

fn feq(q: u32, rho: f32, u: vec3f, c: vec3f, w: f32) -> f32 {
  let cu = dot(c, u);
  return w * rho * (1.0 + 3.0 * cu + 4.5 * cu * cu - 1.5 * dot(u, u));
}

@compute @workgroup_size(${WG})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nwg: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = cellIndex(wg, nwg, lid);
  let n = P.n;
  if (i >= n) { return; }
  var CX = array<i32, 19>(0, 1, -1, 0, 0, 0, 0, 1, -1, 1, -1, 1, -1, 1, -1, 0, 0, 0, 0);
  var CY = array<i32, 19>(0, 0, 0, 1, -1, 0, 0, 1, -1, -1, 1, 0, 0, 0, 0, 1, -1, 1, -1);
  var CZ = array<i32, 19>(0, 0, 0, 0, 0, 1, -1, 0, 0, 0, 0, 1, -1, -1, 1, 1, -1, -1, 1);
  var OP = array<u32, 19>(0u, 2u, 1u, 4u, 3u, 6u, 5u, 8u, 7u, 10u, 9u, 12u, 11u, 14u, 13u, 16u, 15u, 18u, 17u);
  var WT = array<f32, 19>(1.0/3.0, 1.0/18.0, 1.0/18.0, 1.0/18.0, 1.0/18.0, 1.0/18.0, 1.0/18.0,
    1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0, 1.0/36.0);
  let fl = flags[i];
  let kind = fl & 15u;
  let m1 = mac[2u * i + 1u];
  if (kind >= 1u && kind <= 3u) {
    mac[2u * i] = vec4f(0.0, 0.0, 0.0, 1.0);
    return;
  }
  let nx = i32(P.nx); let ny = i32(P.ny); let nz = i32(P.nz);
  let x = i32(i % P.nx); let y = i32((i / P.nx) % P.ny); let z = i32(i / (P.nx * P.ny));
  var f: array<f32, 19>;
  var rho = 0.0;
  var mom = vec3f(0.0);
  for (var q = 0u; q < 19u; q++) {
    let sx = x - CX[q]; let sy = y - CY[q]; let sz = z - CZ[q];
    var v: f32;
    if (sx < 0 || sy < 0 || sz < 0 || sx >= nx || sy >= ny || sz >= nz) {
      v = fin[OP[q] * n + i];
    } else {
      let j = u32(sx + nx * (sy + ny * sz));
      let kj = flags[j] & 15u;
      if (kj >= 1u && kj <= 3u) { v = fin[OP[q] * n + i]; } else { v = fin[q * n + j]; }
    }
    f[q] = v;
    rho += v;
    mom += v * vec3f(f32(CX[q]), f32(CY[q]), f32(CZ[q]));
  }
  if (!(rho > 0.5 && rho < 1.5)) { // lost: start this cell over
    rho = 1.0; mom = vec3f(0.0);
    for (var q = 0u; q < 19u; q++) { f[q] = WT[q]; }
  }
  // forces: buoyancy (Boussinesq) and fans
  var F = vec3f(0.0, rho * P.gBeta * (m1.x - P.tRef), 0.0);
  let obj = fl >> 4u;
  var o0 = vec4f(0.0); var o1 = vec4f(0.0);
  if (obj > 0u) {
    o0 = objs[(obj - 1u) * 3u]; o1 = objs[(obj - 1u) * 3u + 1u];
    if (o0.x == ${OBJ.FAN}.0 && kind == 0u) {
      let un = dot(mom / rho, o1.xyz);
      F += rho * P.fanRelax * (o1.w - un) * o1.xyz;
    }
  }
  var u = (mom + 0.5 * F) / rho;
  let um = length(u);
  if (um > P.uMax) { u *= P.uMax / um; }

  if (kind == ${KIND.INLET}u) {
    u = o1.xyz * o1.w;
    let r = clamp(rho, 0.97, 1.03);
    for (var q = 0u; q < 19u; q++) {
      fout[q * n + i] = feq(q, r, u, vec3f(f32(CX[q]), f32(CY[q]), f32(CZ[q])), WT[q]);
    }
    mac[2u * i] = vec4f(u, r);
    mac[2u * i + 1u] = vec4f(m1.x, 0.0, 0.0, 0.0);
    return;
  }
  if (kind == ${KIND.OUTLET}u) {
    for (var q = 0u; q < 19u; q++) {
      fout[q * n + i] = feq(q, 1.0, u, vec3f(f32(CX[q]), f32(CY[q]), f32(CZ[q])), WT[q]);
    }
    mac[2u * i] = vec4f(u, 1.0);
    mac[2u * i + 1u] = vec4f(m1.x, 0.0, 0.0, 0.0);
    return;
  }

  // non-equilibrium stress, corrected for the forcing
  var pxx = 0.0; var pyy = 0.0; var pzz = 0.0; var pxy = 0.0; var pxz = 0.0; var pyz = 0.0;
  for (var q = 0u; q < 19u; q++) {
    let c = vec3f(f32(CX[q]), f32(CY[q]), f32(CZ[q]));
    let d = f[q] - feq(q, rho, u, c, WT[q]);
    pxx += c.x * c.x * d; pyy += c.y * c.y * d; pzz += c.z * c.z * d;
    pxy += c.x * c.y * d; pxz += c.x * c.z * d; pyz += c.y * c.z * d;
  }
  pxx += u.x * F.x; pyy += u.y * F.y; pzz += u.z * F.z;
  pxy += 0.5 * (u.x * F.y + u.y * F.x); pxz += 0.5 * (u.x * F.z + u.z * F.x); pyz += 0.5 * (u.y * F.z + u.z * F.y);
  let Q = sqrt(pxx * pxx + pyy * pyy + pzz * pzz + 2.0 * (pxy * pxy + pxz * pxz + pyz * pyz));
  let tau = 0.5 * (P.tau0 + sqrt(P.tau0 * P.tau0 + P.smag * Q / rho));
  let nut = (tau - P.tau0) / 3.0;
  let om = 1.0 - 1.0 / tau;
  let fo = 1.0 - 0.5 / tau;
  let tr = (pxx + pyy + pzz) / 3.0;
  for (var q = 0u; q < 19u; q++) {
    let c = vec3f(f32(CX[q]), f32(CY[q]), f32(CZ[q]));
    let neq = 4.5 * WT[q] * (c.x * c.x * pxx + c.y * c.y * pyy + c.z * c.z * pzz
      + 2.0 * (c.x * c.y * pxy + c.x * c.z * pxz + c.y * c.z * pyz) - tr);
    let cu = dot(c, u);
    // Guo forcing split so the full force reaches the momentum (half via the
    // shifted equilibrium, half here) while the stress gets (1 - 1/2tau)(uF + Fu)
    let cF = dot(c, F);
    let S = WT[q] * (1.5 * cF + fo * (9.0 * cu * cF - 3.0 * dot(u, F)));
    fout[q * n + i] = feq(q, rho, u, c, WT[q]) + om * neq + S;
  }
  mac[2u * i] = vec4f(u, rho);
  mac[2u * i + 1u] = vec4f(m1.x, nut, m1.z, 0.0);
}
`;

const THERMAL = COMMON + /* wgsl */`
// Finite-volume heat transport: conservative, second-order upwind (MUSCL with
// a minmod limiter, so no false hot or cold spots) plus molecular and
// turbulent diffusion.
@group(0) @binding(1) var<storage, read> tin: array<f32>;
@group(0) @binding(2) var<storage, read_write> tout: array<f32>;
@group(0) @binding(3) var<storage, read> flags: array<u32>;
@group(0) @binding(4) var<storage, read> objs: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> mac: array<vec4f>;
@group(0) @binding(6) var<storage, read> bodyInfo: array<u32>;
@group(0) @binding(7) var<uniform> BP: array<vec4f, 16>;

fn minmod(a: f32, b: f32) -> f32 {
  if (a * b <= 0.0) { return 0.0; }
  return select(b, a, abs(a) < abs(b));
}
fn isFluid(k: u32) -> bool { return k == 0u || k == 4u || k == 5u; }

@compute @workgroup_size(${WG})
fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nwg: vec3u, @builtin(local_invocation_index) lid: u32) {
  let i = cellIndex(wg, nwg, lid);
  let n = P.n;
  if (i >= n) { return; }
  let fl = flags[i];
  let kind = fl & 15u;
  let m0 = mac[2u * i];
  let m1 = mac[2u * i + 1u];
  if (kind == 1u || kind == 2u) {
    tout[i] = P.tWall;
    mac[2u * i + 1u] = vec4f(P.tWall, 0.0, 0.0, 0.0);
    return;
  }
  if (kind == 3u) {
    let bp = BP[((fl >> 4u) - 1u) & 15u];
    tout[i] = bp.w;
    mac[2u * i + 1u] = vec4f(bp.w, 0.0, 0.0, 0.0);
    return;
  }
  let T = tin[i];
  let u = m0.xyz;
  let obj = fl >> 4u;
  var o0 = vec4f(0.0); var o2 = vec4f(0.0);
  if (obj > 0u) { o0 = objs[(obj - 1u) * 3u]; o2 = objs[(obj - 1u) * 3u + 2u]; }
  if (kind == ${KIND.INLET}u) {
    var Ti = o2.w;
    if (o0.y > 0.5) { Ti = T; } // exhaust fan: keep what is here
    tout[i] = Ti;
    mac[2u * i + 1u] = vec4f(Ti, m1.y, 0.0, 0.0);
    return;
  }
  let nx = i32(P.nx); let ny = i32(P.ny); let nz = i32(P.nz);
  let x = i32(i % P.nx); let y = i32((i / P.nx) % P.ny); let z = i32(i / (P.nx * P.ny));
  if (kind == ${KIND.OUTLET}u) {
    // air leaving takes the room's temperature; air coming in brings the outside's
    var Tb = o2.w;
    if (dot(u, o2.xyz) >= 0.0) {
      // copy from the room-side neighbour
      let nb = vec3i(x, y, z) - vec3i(round(o2.xyz));
      if (nb.x >= 0 && nb.y >= 0 && nb.z >= 0 && nb.x < nx && nb.y < ny && nb.z < nz) {
        Tb = tin[u32(nb.x + nx * (nb.y + ny * nb.z))];
      } else { Tb = T; }
    }
    tout[i] = Tb;
    mac[2u * i + 1u] = vec4f(Tb, m1.y, 0.0, 0.0);
    return;
  }
  let alphaI = P.tauG0 + P.invPrt4 * m1.y; // here: molecular + turbulent diffusivity (lattice units)
  var dT = 0.0;
  var div = 0.0;
  let pos = vec3i(x, y, z);
  let dims = vec3i(nx, ny, nz);
  for (var a = 0; a < 3; a++) {
    for (var sgn = -1; sgn <= 1; sgn += 2) {
      var e = vec3i(0); e[a] = sgn;
      let pj = pos + e;
      if (pj[a] < 0 || pj[a] >= dims[a]) { continue; }
      let j = u32(pj.x + nx * (pj.y + ny * pj.z));
      let kj = flags[j] & 15u;
      if (kj == 2u || kj == 3u) { continue; } // insulated
      if (kj == 1u) { // wall at fixed temperature, half a cell away
        dT -= 2.0 * min(alphaI, 0.08) * (T - P.tWall);
        continue;
      }
      let Tj = tin[j];
      let uj = mac[2u * j];
      // velocity through the face, pointing from i to j
      let uf = 0.5 * (u[a] + uj[a]) * f32(sgn);
      div += uf;
      // upwind value with limited slope
      var Tf: f32;
      if (uf >= 0.0) {
        let pk = pos - e;
        var Tk = T;
        if (pk[a] >= 0 && pk[a] < dims[a]) {
          let k = u32(pk.x + nx * (pk.y + ny * pk.z));
          if (isFluid(flags[k] & 15u)) { Tk = tin[k]; }
        }
        Tf = T + 0.5 * minmod(T - Tk, Tj - T);
      } else {
        let pk = pj + e;
        var Tk = Tj;
        if (pk[a] >= 0 && pk[a] < dims[a]) {
          let k = u32(pk.x + nx * (pk.y + ny * pk.z));
          if (isFluid(flags[k] & 15u)) { Tk = tin[k]; }
        }
        Tf = Tj - 0.5 * minmod(Tj - T, Tk - Tj);
      }
      let alphaJ = P.tauG0 + P.invPrt4 * mac[2u * j + 1u].y;
      let af = min(0.5 * (alphaI + alphaJ), 0.08);
      dT -= uf * Tf + af * (T - Tj);
    }
  }
  var src = 0.0;
  var Wout = 0.0;
  if (o0.x == ${OBJ.HEATER}.0) { src += o0.z; }
  let bi = bodyInfo[i];
  if (bi != 0u) {
    let faces = f32((bi >> 4u) & 15u);
    let bp = BP[((bi >> 8u) & 3u) * 4u + ((bi & 15u) - 1u)]; // Rcl, fcl, area per face, skin temp
    let v = length(u) * P.velScale;
    let hc = max(2.38 * pow(max(abs(bp.w - T), 0.01), 0.25), 12.1 * sqrt(v));
    let h = hc + P.hr;
    let To = (hc * T + P.hr * P.tWall) / h;
    let qdry = (bp.w - To) / (bp.x + 1.0 / (bp.y * h));
    Wout = qdry * hc / h * faces * bp.z; // convective part, watts into this cell
    src += Wout * P.heatK;
  }
  // advection of a uniform field must not change it: correct for the
  // small divergence of the (weakly compressible) lattice velocity
  var Tn = T + dT + T * div + src;
  Tn = clamp(Tn, P.tMin, P.tMax);
  tout[i] = Tn;
  mac[2u * i + 1u] = vec4f(Tn, m1.y, Wout, 0.0);
}
`;

const SAMPLE = COMMON + /* wgsl */`
@group(0) @binding(1) var<storage, read> mac: array<vec4f>;
@group(0) @binding(2) var<storage, read> list: array<u32>;
@group(0) @binding(3) var<storage, read_write> outv: array<vec4f>;
struct Count { count: u32, a: u32, b: u32, c: u32 };
@group(0) @binding(4) var<uniform> C: Count;
@compute @workgroup_size(${WG})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let k = gid.x;
  if (k >= C.count) { return; }
  let i = list[k];
  let a = mac[2u * i]; let b = mac[2u * i + 1u];
  outv[k] = vec4f(length(a.xyz) * P.velScale, b.x, b.z, a.y * P.velScale);
}
`;

function packParams(p) {
  const buf = new ArrayBuffer(80);
  const u = new Uint32Array(buf), f = new Float32Array(buf);
  u[0] = p.nx; u[1] = p.ny; u[2] = p.nz; u[3] = p.n;
  f[4] = p.tau0; f[5] = p.smag; f[6] = p.gBeta; f[7] = p.tRef;
  f[8] = p.tauG0; f[9] = p.invPrt4; f[10] = p.velScale; f[11] = p.heatK;
  f[12] = p.tWall; f[13] = p.hr; f[14] = p.fanRelax; f[15] = p.uMax;
  f[16] = p.tMin; f[17] = p.tMax; f[18] = p.time; f[19] = 0;
  return buf;
}

export async function initGPU() {
  if (!navigator.gpu) throw new Error('This window has no WebGPU. Update Microsoft Edge (or Chrome) and your graphics driver.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('No graphics card was offered to WebGPU. Update your graphics driver.');
  const lim = adapter.limits;
  const device = await adapter.requestDevice({
    requiredLimits: {
      maxStorageBufferBindingSize: lim.maxStorageBufferBindingSize,
      maxBufferSize: lim.maxBufferSize,
      maxStorageBuffersPerShaderStage: Math.min(lim.maxStorageBuffersPerShaderStage, 10),
      maxComputeWorkgroupsPerDimension: lim.maxComputeWorkgroupsPerDimension,
    },
  });
  const info = adapter.info || {};
  return { adapter, device, name: [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'GPU', maxBinding: Number(lim.maxStorageBufferBindingSize) };
}

export function maxCellsFor(gpu) {
  // the biggest buffer is 19 floats per cell
  return Math.min(8e6, Math.floor(gpu.maxBinding / (19 * 4)));
}

export class Solver {
  constructor(gpu, grid, scen, cat, bodyParams) {
    this.device = gpu.device;
    this.grid = grid;
    this.scen = scen;
    this.cat = cat;
    const { nx, ny, nz, n, dx } = grid;
    const R = scen.room;
    // time step from the fastest air in the room
    let uChar = 0.7;
    for (const o of grid.objs) if (o.speed) uChar = Math.max(uChar, o.speed);
    const dt = U_LB_MAX * dx / (uChar * 1.15);
    const velScale = dx / dt;
    const nuLb = Math.max(NU_AIR * dt / (dx * dx), +(globalThis.NU_FLOOR || 2.0e-5));
    const alphaLb = ALPHA_AIR * dt / (dx * dx);
    this.dt = dt; this.velScale = velScale;
    this.params = {
      nx, ny, nz, n,
      tau0: 0.5 + 3 * nuLb, smag: 18 * Math.SQRT2 * 0.17 * 0.17, gBeta: 9.81 / (R.air_temp + 273.15) * dt * dt / dx, tRef: R.air_temp,
      tauG0: alphaLb, invPrt4: 1 / 0.85, velScale, heatK: dt / (RHO_CP * dx * dx * dx),
      tWall: R.wall_temp, hr: 4.7, fanRelax: 0.12, uMax: 0.16,
      tMin: -20, tMax: 80, time: 0,
    };
    this.effNu = nuLb * dx * dx / dt;
    this.time = 0; this.steps = 0;
    const d = this.device;
    const S = GPUBufferUsage;
    const mk = (size, usage) => d.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage });
    this.f = [mk(19 * n * 4, S.STORAGE | S.COPY_DST), mk(19 * n * 4, S.STORAGE | S.COPY_DST)];
    this.g = [mk(n * 4, S.STORAGE | S.COPY_DST), mk(n * 4, S.STORAGE | S.COPY_DST)];
    this.mac = mk(8 * n * 4, S.STORAGE | S.COPY_DST | S.COPY_SRC);
    this.flags = mk(n * 4, S.STORAGE | S.COPY_DST);
    this.bodyInfo = mk(n * 4, S.STORAGE | S.COPY_DST);
    this.objsBuf = mk(Math.max(1, grid.objs.length) * OBJ_STRIDE * 4, S.STORAGE | S.COPY_DST);
    this.paramBuf = mk(80, S.UNIFORM | S.COPY_DST);
    this.bodyBuf = mk(16 * 16, S.UNIFORM | S.COPY_DST);
    d.queue.writeBuffer(this.flags, 0, grid.flags);
    d.queue.writeBuffer(this.bodyInfo, 0, grid.bodyInfo);
    d.queue.writeBuffer(this.bodyBuf, 0, bodyParams);
    this.writeObjects(0);
    d.queue.writeBuffer(this.paramBuf, 0, packParams(this.params));
    this.reset();

    const mod = (code) => d.createShaderModule({ code });
    this.fluidPipe = d.createComputePipeline({ layout: 'auto', compute: { module: mod(FLUID), entryPoint: 'main' } });
    this.thermPipe = d.createComputePipeline({ layout: 'auto', compute: { module: mod(THERMAL), entryPoint: 'main' } });
    this.samplePipe = d.createComputePipeline({ layout: 'auto', compute: { module: mod(SAMPLE), entryPoint: 'main' } });
    const bg = (pipe, bufs) => d.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: bufs.map((b, k) => ({ binding: k, resource: { buffer: b } })) });
    this.fluidBG = [0, 1].map(a => bg(this.fluidPipe, [this.paramBuf, this.f[a], this.f[1 - a], this.flags, this.objsBuf, this.mac]));
    this.thermBG = [0, 1].map(a => bg(this.thermPipe, [this.paramBuf, this.g[a], this.g[1 - a], this.flags, this.objsBuf, this.mac, this.bodyInfo, this.bodyBuf]));
    this.cur = 0;
    const groups = Math.ceil(n / WG);
    this.dispatch = groups <= 32768 ? [groups, 1] : [32768, Math.ceil(groups / 32768)];

    // sample list: the air next to each person, then a spread of room cells
    const list = [];
    this.bodySlices = grid.bodies.map(b => { const s = list.length; list.push(...b.near); return [s, list.length]; });
    const roomStart = list.length;
    const fluid = [];
    for (let i = 0; i < n; i++) if ((grid.flags[i] & 15) === KIND.FLUID) fluid.push(i);
    const want = Math.min(fluid.length, 24000);
    const step = fluid.length / want;
    for (let k = 0; k < want; k++) list.push(fluid[Math.floor(k * step)]);
    this.roomSlice = [roomStart, list.length];
    this.fluidCells = fluid;
    this.spotStart = this.sampleCount = list.length; this.spotSlices = []; const room4 = list.length + MAX_SPOTS * SPOT_CELLS;  // the spots go at the end, so they can move without starting the air again
    this.listBuf = mk(room4 * 4, S.STORAGE | S.COPY_DST);
    d.queue.writeBuffer(this.listBuf, 0, new Uint32Array(list));
    this.sampleOut = mk(room4 * 16, S.STORAGE | S.COPY_SRC);
    this.countBuf = mk(16, S.UNIFORM | S.COPY_DST);
    d.queue.writeBuffer(this.countBuf, 0, new Uint32Array([list.length, 0, 0, 0]));
    this.sampleBG = bg(this.samplePipe, [this.paramBuf, this.mac, this.listBuf, this.sampleOut, this.countBuf]);
    this.readBufs = [];
    this.list = list;
  }

  // Measure the air at these places, { id, at: [x, y, z] in metres } each: the free cells within `radius` of it
  // (or the nearest one). Can be called at any time; the air just goes on.
  setSpots(points, radius = 0.1) {
    const { nx, ny, nz, dx, flags } = this.grid, cells = []; this.spotSlices = points.slice(0, MAX_SPOTS).map(({ id, at: p }) => {
      const near = []; for (let R = radius; !near.length && R < 0.6; R += dx) { const a = p.map((v, q) => Math.max(1, Math.floor((v - R) / dx) + 1)), b = p.map((v, q) => Math.min([nx, ny, nz][q] - 2, Math.floor((v + R) / dx) + 1)); for (let k = a[2]; k <= b[2]; k++) for (let j = a[1]; j <= b[1]; j++) for (let i = a[0]; i <= b[0]; i++) { const c = i + nx * (j + ny * k), far = Math.hypot((i - 0.5) * dx - p[0], (j - 0.5) * dx - p[1], (k - 0.5) * dx - p[2]); if ((flags[c] & 15) === KIND.FLUID && far <= Math.max(R, 0.9 * dx)) near.push([far, c]); } }
      near.sort((q, r) => q[0] - r[0]); const at = this.spotStart + cells.length; cells.push(...near.slice(0, SPOT_CELLS).map(q => q[1])); return { id, from: at, to: this.spotStart + cells.length };
    });
    if (cells.length) this.device.queue.writeBuffer(this.listBuf, this.spotStart * 4, new Uint32Array(cells)); this.sampleCount = this.spotStart + cells.length; this.device.queue.writeBuffer(this.countBuf, 0, new Uint32Array([this.sampleCount, 0, 0, 0]));
  }

  reset() {
    const { n } = this.grid; const d = this.device; const T0 = this.scen.room.air_temp;
    const W19 = [1 / 3, ...Array(6).fill(1 / 18), ...Array(12).fill(1 / 36)];
    const chunk = 1 << 20;
    const fill = (buf, weights, mul) => {
      for (let q = 0; q < weights.length; q++) {
        const v = new Float32Array(Math.min(chunk, n)).fill(weights[q] * mul);
        for (let o = 0; o < n; o += chunk) d.queue.writeBuffer(buf, (q * n + o) * 4, v, 0, Math.min(chunk, n - o));
      }
    };
    for (const b of this.f) fill(b, W19, 1);
    for (const b of this.g) fill(b, [1], T0);
    const m = new Float32Array(8 * Math.min(chunk, n));
    for (let k = 0; k < m.length; k += 8) { m[k + 3] = 1; m[k + 4] = T0; }
    for (let o = 0; o < n; o += chunk) d.queue.writeBuffer(this.mac, o * 32, m, 0, 8 * Math.min(chunk, n - o));
    this.time = 0; this.steps = 0; this.cur = 0;
  }

  // Object table, with oscillating fans turned to where they point at time t.
  writeObjects(t) {
    const g = this.grid; const arr = new Float32Array(Math.max(1, g.objs.length) * OBJ_STRIDE);
    const vs = this.velScale || 1;
    g.objs.forEach((o, k) => {
      const b = k * OBJ_STRIDE;
      arr[b] = o.type;
      arr[b + 1] = o.exhaust ? 1 : 0;
      if (o.type === OBJ.HEATER) arr[b + 2] = o.cells ? (o.power / o.cells) * (this.params?.heatK ?? 0) : 0;
      let dir = o.dir || [0, 0, 0];
      if (o.type === OBJ.FAN && o.osc) dir = dirFrom(o.yaw + (o.osc / 2) * Math.sin(2 * Math.PI * t / 14), o.pitch);
      arr[b + 4] = dir[0]; arr[b + 5] = dir[1]; arr[b + 6] = dir[2];
      arr[b + 7] = Math.min((o.speed || 0) / vs, 0.12);
      const nrm = o.normal || [0, 0, 0];
      arr[b + 8] = nrm[0]; arr[b + 9] = nrm[1]; arr[b + 10] = nrm[2];
      arr[b + 11] = o.type === OBJ.OUTLET ? o.ext : (o.temp ?? 0);
    });
    this.device.queue.writeBuffer(this.objsBuf, 0, arr);
    this.hasOsc = g.objs.some(o => o.osc);
  }

  // Encode `count` time steps into one command buffer.
  step(count) {
    const d = this.device;
    if (this.hasOsc) this.writeObjects(this.time);
    const enc = d.createCommandEncoder();
    const pass = enc.beginComputePass();
    for (let s = 0; s < count; s++) {
      pass.setPipeline(this.fluidPipe); pass.setBindGroup(0, this.fluidBG[this.cur]); pass.dispatchWorkgroups(this.dispatch[0], this.dispatch[1]);
      pass.setPipeline(this.thermPipe); pass.setBindGroup(0, this.thermBG[this.cur]); pass.dispatchWorkgroups(this.dispatch[0], this.dispatch[1]);
      this.cur ^= 1;
    }
    pass.end();
    d.queue.submit([enc.finish()]);
    this.steps += count; this.time += count * this.dt;
  }

  // Read the sampled cells: [speed m/s, temperature, watts from skin, vertical speed m/s] each.
  async sample() {
    if (this.destroyed) return null;
    const d = this.device;
    let rb = this.readBufs.pop();
    if (!rb) rb = d.createBuffer({ size: (this.spotStart + MAX_SPOTS * SPOT_CELLS) * 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST });
    const spots = this.spotSlices;
    const enc = d.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(this.samplePipe); pass.setBindGroup(0, this.sampleBG);
    pass.dispatchWorkgroups(Math.ceil(this.sampleCount / WG));
    pass.end();
    enc.copyBufferToBuffer(this.sampleOut, 0, rb, 0, this.sampleCount * 16);
    d.queue.submit([enc.finish()]);
    const at = this.time;
    try { await rb.mapAsync(GPUMapMode.READ); } catch { return null; } // solver replaced meanwhile
    const data = new Float32Array(rb.getMappedRange().slice(0));
    rb.unmap();
    this.readBufs.push(rb);
    return { data, time: at, spots };
  }

  destroy() {
    this.destroyed = true;
    for (const b of [...this.f, ...this.g, this.mac, this.flags, this.bodyInfo, this.objsBuf, this.paramBuf, this.bodyBuf, this.listBuf, this.sampleOut, this.countBuf, ...this.readBufs]) b.destroy();
  }
}
