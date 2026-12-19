// 3D air, heat and smoke on the graphics card (WebGPU compute).
//
// Air:     lattice Boltzmann D3Q19, recursive regularized collision (third order),
//          Smagorinsky large-eddy turbulence, small random nudges where heat or fans
//          drive the air, so plumes and jets break up the way real ones do.
// Walls:   air next to a smooth surface feels the friction of a real turbulent boundary
//          layer (Werner-Wengle law) instead of sticking to a coarse grid. Sharp edges
//          stay no-slip, so the flow lets go of them. Curved things in the wind use the
//          true distance to their surface.
// Heat:    finite volumes (MUSCL, monotonized central limiter) carried by that air, with
//          turbulent mixing. Surfaces give off set watts, or sit at a set temperature and
//          pass heat with a standard convection correlation.
// Smoke:   a passive tracer carried the same way.
// Lift:    from the density of an ideal gas, (T - T0) / T, so very hot air is right too.
//
// tests/accuracy holds a second version of the same equations for the processor;
// the two are run against each other and against published measurements.
//
// grid: { nx, ny, nz, dx, cells, mats, T0, T, S, u0, nrm, forceList, bodies }
// A cell word: bits 0-17 links that meet a wall or an opening, 18-20 kind (a fluid cell
// uses bit 20 for "touches an opening"), 21-30 material, 31 smooth wall next to it.

export const KIND = { FLUID: 0, SOLID: 1, INLET: 2, OUTLET: 3, OPEN: 7 };
export const MAT = 16, MAX_MATS = 1024;
export const AIR = { rho: 1.2, cp: 1006, nu: 1.5e-5, alpha: 2.1e-5, g: 9.81 };
export const cellWord = (kind, mat) => ((kind << 18) | (mat << 21)) >>> 0;

export const C = [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 0], [-1, -1, 0], [1, -1, 0], [-1, 1, 0], [1, 0, 1], [-1, 0, -1], [1, 0, -1], [-1, 0, 1], [0, 1, 1], [0, -1, -1], [0, 1, -1], [0, -1, 1]];
const QS = Array.from({ length: 18 }, (_, k) => k + 1), opp = (q) => (q % 2 ? q + 1 : q - 1), WA = 1 / 18, WD = 1 / 36, wt = (q) => (q < 7 ? WA : WD);
const WG = 64, GROUP = 128, LIST = 64;

const num = (v) => { const s = String(v); return /[.e]/.test(s) ? s : s + '.0'; };
const u32 = (v) => (v >>> 0) + 'u';
const vec = (c) => `vec3f(${c.map(num).join(', ')})`;
// c . v written out, without the zeros
const dotc = (c, v) => { let s = ''; 'xyz'.split('').forEach((a, k) => { if (c[k]) s += (c[k] < 0 ? ' - ' : s ? ' + ' : '') + `${v}.${a}`; }); return `(${s.trim()})`; };
const offset = (g, q) => C[q][0] + g.nx * (C[q][1] + g.ny * C[q][2]);
const ON = (q) => `(fl & ${1 << (q - 1)}u) != 0u`;

const HEAD = (g) => /* wgsl */`
struct Params { nx: i32, ny: i32, nz: i32, n: u32, tau0: f32, smag: f32, buoy: f32, tRef: f32, alpha0: f32, invPrt: f32, uMax: f32, sc: f32, hK: f32, velScale: f32, tMin: f32, tMax: f32, fixT: f32, fixS: f32, tick: u32, stir: f32, slip: f32, p0: f32, p1: f32, p2: f32 };
@group(0) @binding(0) var<uniform> P: Params;
const N = ${g.n}u; const NX = ${g.nx}u; const NXY = ${g.nx * g.ny}u;
fn at(wg: vec3u, nwg: vec3u, lid: u32) -> u32 { return (wg.y * nwg.x + wg.x) * ${WG}u + lid; }
fn kindOf(c: u32) -> u32 { return (c >> 18u) & 3u; }
fn matOf(c: u32) -> u32 { return ((c >> 21u) & 1023u) * ${MAT}u; }
fn hash(a: u32) -> u32 { var x = a; x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
fn lean(x: u32, y: u32, z: u32, s: u32) -> vec3f { let h = hash((x >> s) + 211u * (y >> s) + 49297u * (z >> s) + 7919u * P.tick); return vec3f(f32(h & 1023u), f32((h >> 10u) & 1023u), f32((h >> 20u) & 1023u)) / 511.5 - 1.0; }
`;
const ENTRY = `@compute @workgroup_size(${WG}) fn main(@builtin(workgroup_id) wg: vec3u, @builtin(num_workgroups) nwg: vec3u, @builtin(local_invocation_index) lid: u32)`;

// ---------- air: loads and walls, shared with the force reading ----------
const LOADS = (g) => '  var h0 = fin[i];\n' + QS.map(q => `  var h${q} = fin[select(${q * g.n}u + i + ${u32(-offset(g, q))}, ${opp(q) * g.n}u + i, ${ON(q)})];\n`).join('');
const WALLFN = /* wgsl */`
// friction of a turbulent boundary layer, from the speed one half cell out (Werner and Wengle 1993)
fn stress(m: f32, nu: f32) -> f32 { return select(pow(7.2 * pow(nu, 1.142857) + 0.13769 * pow(nu, 0.142857) * m, 1.75), 2.0 * nu * m, m < 69.7 * nu); }
`;
const WALLS = (g) => `
  if ((fl >> 31u) != 0u && (fl & 0x100000u) == 0u && P.slip > 0.0) {
    let nuW = (P.tau0 - 0.5) / 3.0; let v0 = vel[i].xyz; var fF = vec3f(0.0);
${[1, 2, 3, 4, 5, 6].map(q => `    if (${ON(q)}) { fF += ${vec(C[q])}; }`).join('\n')}
    if (nrm[i] != 0u) { // curved: the surface cuts each link at its own distance
      let c0 = nrm[i]; var nn = vec3f(f32(i32(c0 << 24u) >> 24u), f32(i32(c0 << 16u) >> 24u), f32(i32(c0 << 8u) >> 24u)); nn *= inverseSqrt(max(dot(nn, nn), 1.0));
      let dw = f32(c0 >> 24u) / 128.0; let r0 = prs[i]; let uu0 = 1.5 * dot(v0, v0); var e = v0 - dot(v0, nn) * nn; let m = length(e); e /= max(m, 1e-7); var B = 0.0; var K = 0.0;
${QS.map(q => `      var a${q} = h${q}; var l${q} = 0.0; if (${ON(q)}) { let cn = ${dotc(C[q], 'nn')}; l${q} = select(0.5, clamp(dw / max(cn, 0.05), 0.0, 1.0), cn > 0.05); let cu = ${dotc(C[q], 'v0')}; let hi = select(h${opp(q)}, h${q}, ${ON(opp(q))}); a${q} = (hi + ${num(wt(q))} * (3.0 * cu - 4.5 * cu * cu + uu0) + l${q} * fin[${q * g.n}u + i]) / (1.0 + l${q}); let ce = ${dotc(C[q], 'e')}; B += (a${q} + h${q} - ${num(2 * wt(q))} * r0) * ce; K += ${num(3 * wt(q))} * ce * ce / (1.0 + l${q}); }`).join('\n')}
      var s = clamp((-stress(m, nuW) * max(dot(fF, nn), 0.0) - B) / max(K, 1e-6), 0.0, 1.5 * m) * P.slip; if (K < 1e-4) { s = m; }
${QS.map(q => `      if (${ON(q)}) { let ce = s * ${dotc(C[q], 'e')}; h${q} = a${q} + ${num(wt(q))} * (3.0 * ce + 4.5 * ce * ce - 1.5 * s * s) / (1.0 + l${q}); }`).join('\n')}
    } else { // flat, half a cell away
      var nn = vec3f(0.0);
${QS.map(q => `      if (${ON(q)}) { nn += ${vec(C[q].map(v => v * wt(q)))}; }`).join('\n')}
      let l2 = dot(nn, nn);
      if (l2 > 1e-5) {
        nn *= inverseSqrt(l2); var e = v0 - wv; e -= dot(e, nn) * nn; let m = length(e);
        if (m > 1e-7) {
          e /= m; var B = 0.0; var K = 0.0;
${QS.map(q => `          if (${ON(q)}) { let ce = ${dotc(C[q], 'e')}; B += (2.0 * h${q} - ${num(6 * wt(q))} * ${dotc(C[q], 'wv')}) * ce; K += ${num(6 * wt(q))} * ce * ce; }`).join('\n')}
          let s = clamp((-stress(m, nuW) * length(fF) - B) / max(K, 1e-6), -m, 2.0 * m) * P.slip;
${QS.map(q => `          if (${ON(q)}) { h${q} += ${num(6 * wt(q))} * s * ${dotc(C[q], 'e')}; }`).join('\n')}
        }
      }
    }
  }
`;

const FLUID = (g) => HEAD(g) + WALLFN + /* wgsl */`
@group(0) @binding(1) var<storage, read> fin: array<f32>;
@group(0) @binding(2) var<storage, read_write> fout: array<f32>;
@group(0) @binding(3) var<storage, read> cells: array<u32>;
@group(0) @binding(4) var<storage, read> mats: array<f32>;
@group(0) @binding(5) var<storage, read> sT: array<vec2f>;
@group(0) @binding(6) var<storage, read_write> vel: array<vec4f>;
@group(0) @binding(7) var<storage, read_write> prs: array<f32>;
@group(0) @binding(8) var<storage, read> nrm: array<u32>;

// edges of the simulated box: wind coming in, air going out, openings to still air
fn ends(i: u32, fl: u32) {
  let a = matOf(fl); let nb = u32(i32(i) + i32(mats[a + 3u]));
  if (((fl >> 18u) & 7u) == 7u) { vel[i] = vec4f(vel[nb].xyz, 0.0); prs[i] = 0.0; return; }
  var h: array<f32, 19>; h[0] = fin[nb]; var rn = h[0]; var jn = vec3f(0.0);
${QS.map(q => `  h[${q}] = fin[${q * g.n}u + nb]; rn += h[${q}]; jn += h[${q}] * ${vec(C[q])};`).join('\n')}
  let un = jn / (1.0 + rn); var u = vec3f(mats[a], mats[a + 1u], mats[a + 2u]); var r = rn; let cs = 0.577350269;
  if (kindOf(fl) == 3u) { let um = length(un); u = un * select(1.0, P.uMax / max(um, 1e-9), um > P.uMax); r = 0.97 * rn; }
  else if (mats[a + 7u] > 0.0) { u += length(u) * mats[a + 7u] * lean(i % NX, (i / NX) % u32(P.ny), i / NXY, 1u); }
  else { let B = length(u); let iB = 1.0 / max(B, 1e-9); let A = dot(un, u) * iB - cs * rn; u *= 0.5 * (B + A) * iB; r = (B - A) / (2.0 * cs); }
  let uu = dot(u, u); let nn = dot(un, un);
  fout[i] = ${num(1 / 3)} * (r - (1.0 + r) * 1.5 * uu) + h[0] - ${num(1 / 3)} * (rn - (1.0 + rn) * 1.5 * nn);
${QS.map(q => `  { let cu = ${dotc(C[q], 'u')}; let cn = ${dotc(C[q], 'un')}; fout[${q * g.n}u + i] = ${num(wt(q))} * (r + (1.0 + r) * (3.0 * cu + 4.5 * cu * cu - 1.5 * uu)) + h[${q}] - ${num(wt(q))} * (rn + (1.0 + rn) * (3.0 * cn + 4.5 * cn * cn - 1.5 * nn)); }`).join('\n')}
  vel[i] = vec4f(u, 0.0); prs[i] = r;
}

${ENTRY} {
  let i = at(wg, nwg, lid); if (i >= N) { return; }
  let fl = cells[i]; let kind = kindOf(fl); if (kind == 1u) { return; } if (kind != 0u) { ends(i, fl); return; }
  let x = i % NX; let y = (i / NX) % u32(P.ny); let z = i / NXY;
${LOADS(g)}
  if ((fl & 0x100000u) != 0u) { // openings: still outside air at its own pressure (anti bounce-back)
    let v = vel[i].xyz; let uu = 1.5 * dot(v, v);
${QS.map(q => `    if (${ON(q)}) { let cj = cells[i + ${u32(-offset(g, q))}]; if (((cj >> 18u) & 7u) == 7u) { let k = matOf(cj); let cu = ${dotc(C[q], 'v')}; let un = dot(v, vec3f(mats[k], mats[k + 1u], mats[k + 2u])); let r0 = mats[k + 6u] * (f32(i32(y) - ${C[q][1]}) - mats[k + 7u]) - select(0.0, uu, un < 0.0); h${q} = ${num(2 * wt(q))} * (r0 + (1.0 + r0) * (4.5 * cu * cu - uu)) - h${q}; } }`).join('\n')}
  }
  let mi = matOf(fl); var dir = vec3f(0.0); var dw0 = 0.0; var relax = 0.0; var poro = 0.0; var wv = vec3f(0.0); var spg = 0.0;
  if (mi != 0u) {
    dir = vec3f(mats[mi], mats[mi + 1u], mats[mi + 2u]); dw0 = mats[mi + 3u]; relax = mats[mi + 4u]; poro = mats[mi + 5u]; wv = vec3f(mats[mi + 12u], mats[mi + 13u], mats[mi + 14u]); spg = mats[mi + 15u];
    if (any(wv != vec3f(0.0))) { // a wall that moves, like a road under a car
${QS.map(q => `      if (${ON(q)}) { h${q} += ${num(6 * wt(q))} * ${dotc(C[q], 'wv')}; }`).join('\n')}
    }
  }
${WALLS(g)}
${[1, 3, 5, 7, 9, 11, 13, 15, 17].map(q => `  var s${q} = h${q} + h${q + 1}; var d${q} = h${q} - h${q + 1};`).join('\n')}
  var r = h0 + s1 + s3 + s5 + s7 + s9 + s11 + s13 + s15 + s17;
  var m = vec3f(d1 + d7 + d9 + d11 + d13, d3 + d7 - d9 + d15 + d17, d5 + d11 - d13 + d15 - d17);
  var sd = vec3f(s1 + s7 + s9 + s11 + s13, s3 + s7 + s9 + s15 + s17, s5 + s11 + s13 + s15 + s17); var so = vec3f(s7 - s9, s11 - s13, s15 - s17); // xy xz yz
  if (!(abs(r) < 0.6)) { r = 0.0; m = vec3f(0.0); sd = vec3f(0.0); so = vec3f(0.0); }
  let rho = 1.0 + r; let T = sT[i].x; let lift = rho * P.buoy * (T - P.tRef) / (T + 273.15); var F = vec3f(0.0, lift, 0.0); var push = vec3f(0.0);
  if (dw0 != 0.0 || relax != 0.0) { push = rho * relax * (dw0 - dot(m, dir) / rho) * dir; }
  if (abs(T - P.tRef) > 0.2 || relax != 0.0) { let l = lean(x, y, z, 2u); let p = 0.4 * length(push); let e = abs(lift) + p; F += P.stir * vec3f(e * l.x, p * l.y, e * l.z); }
  F += push;
  var u = (m + 0.5 * F) / rho;
  if (poro > 0.0) { let k = 2.0 / (1.0 + sqrt(1.0 + poro * length(u))); let a = u * k; F += 2.0 * rho * (a - u); u = a; }
  let um = length(u); if (um > P.uMax) { u *= P.uMax / um; }
  let j = rho * u;
  var pd = sd - r / 3.0 - j * u + u * F; var po = so - vec3f(j.x * u.y, j.x * u.z, j.y * u.z) + 0.5 * vec3f(u.x * F.y + u.y * F.x, u.x * F.z + u.z * F.x, u.y * F.z + u.z * F.y);
  pd -= (pd.x + pd.y + pd.z) / 3.0; // squeezing (sound) is damped fully, shear as usual
  let Qn = sqrt(dot(pd, pd) + 2.0 * dot(po, po)); let t0 = P.tau0 + 3.0 * spg; let tau = 0.5 * (t0 + sqrt(t0 * t0 + P.smag * Qn / rho)); let om = 1.0 - 1.0 / tau; let fo = 1.0 - 0.5 / tau;
  pd *= om; po *= om;
  let gt = dot(u, F) / 3.0; let ad = j * u + pd + 2.0 * fo * (u * F - gt) + gt;
  let ao = vec3f(j.x * u.y, j.x * u.z, j.y * u.z) + po + fo * vec3f(u.x * F.y + u.y * F.x, u.x * F.z + u.z * F.x, u.y * F.z + u.z * F.y);
  let bxxy = j.x * u.x * u.y + 2.0 * u.x * po.x + u.y * pd.x; let bxyy = j.x * u.y * u.y + 2.0 * u.y * po.x + u.x * pd.y; let bxxz = j.x * u.x * u.z + 2.0 * u.x * po.y + u.z * pd.x;
  let bxzz = j.x * u.z * u.z + 2.0 * u.z * po.y + u.x * pd.z; let byyz = j.y * u.y * u.z + 2.0 * u.y * po.z + u.z * pd.y; let byzz = j.y * u.z * u.z + 2.0 * u.z * po.z + u.y * pd.z;
  let G = j + 0.5 * F; let e0 = r - 1.5 * (ad.x + ad.y + ad.z); var E: f32; var O: f32;
  fout[i] = e0 / 3.0;
${[
    [1, 'e0 + 4.5 * ad.x', '3.0 * G.x - 9.0 * (bxyy + bxzz)'], [3, 'e0 + 4.5 * ad.y', '3.0 * G.y - 9.0 * (bxxy + byzz)'], [5, 'e0 + 4.5 * ad.z', '3.0 * G.z - 9.0 * (bxxz + byyz)'],
    [7, 'e0 + 4.5 * (ad.x + ad.y + 2.0 * ao.x)', '3.0 * (G.x + G.y) + 9.0 * (bxxy + bxyy)'], [9, 'e0 + 4.5 * (ad.x + ad.y - 2.0 * ao.x)', '3.0 * (G.x - G.y) + 9.0 * (bxyy - bxxy)'],
    [11, 'e0 + 4.5 * (ad.x + ad.z + 2.0 * ao.y)', '3.0 * (G.x + G.z) + 9.0 * (bxxz + bxzz)'], [13, 'e0 + 4.5 * (ad.x + ad.z - 2.0 * ao.y)', '3.0 * (G.x - G.z) + 9.0 * (bxzz - bxxz)'],
    [15, 'e0 + 4.5 * (ad.y + ad.z + 2.0 * ao.z)', '3.0 * (G.y + G.z) + 9.0 * (byyz + byzz)'], [17, 'e0 + 4.5 * (ad.y + ad.z - 2.0 * ao.z)', '3.0 * (G.y - G.z) + 9.0 * (byzz - byyz)'],
  ].map(([q, e, o]) => `  E = ${num(wt(q))} * (${e}); O = ${num(wt(q))} * (${o}); fout[${q * g.n}u + i] = E + O; fout[${(q + 1) * g.n}u + i] = E - O;`).join('\n')}
  vel[i] = vec4f(u, (tau - P.tau0) / 3.0); prs[i] = r;
}
`;

// ---------- heat and smoke ----------
const SCALAR = (g) => HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> sin0: array<vec2f>;
@group(0) @binding(2) var<storage, read_write> sout: array<vec2f>;
@group(0) @binding(3) var<storage, read> cells: array<u32>;
@group(0) @binding(4) var<storage, read> mats: array<f32>;
@group(0) @binding(5) var<storage, read> vel: array<vec4f>;
fn mc(a: vec2f, b: vec2f) -> vec2f { return 0.5 * (sign(a) + sign(b)) * min(0.5 * abs(a + b), 2.0 * min(abs(a), abs(b))); }
${ENTRY} {
  let i = at(wg, nwg, lid); if (i >= N) { return; }
  let fl = cells[i]; let kind = kindOf(fl); if (kind == 1u) { return; } let v = vel[i];
  if (kind != 0u) {
    let a = matOf(fl); let nb = u32(i32(i) + i32(mats[a + 3u])); var s = vec2f(mats[a + 4u], mats[a + 5u]);
    if (kind == 2u) { if (mats[a + 6u] > 0.5) { s = sin0[nb]; } } else if (dot(v.xyz, vec3f(mats[a], mats[a + 1u], mats[a + 2u])) >= 0.0) { s = sin0[nb]; }
    sout[i] = s; return;
  }
  let s = sin0[i]; let spd = length(v.xyz) * P.velScale; var d = vec2f(0.0); var q = vec2f(0.0); var div = 0.0; let ref0 = vec2f(P.tRef, 0.0);
${[['x', 1], ['y', g.nx], ['z', g.nx * g.ny]].flatMap(([a, st]) => [-1, 1].map(sg => { const o = sg * st; return /* wgsl */`
  { let jn = i + ${u32(o)}; let cj = cells[jn];
    if (kindOf(cj) == 1u) {
      let ms = matOf(cj);
      if (ms != 0u) { var w = mats[ms + 2u]; if (mats[ms] == 1.0) { let e = mats[ms + 1u] - s.x; let f = 6.0 * pow(spd + 1e-6, 0.8); let h = pow(3.375 * abs(e) + f * f * f, 0.33333333); w = min(P.hK * h, 0.3) * e; } q += vec2f(w, mats[ms + 3u]); }
    } else {
      let sj = sin0[jn]; let vj = vel[jn]; let vent = kindOf(cj) == 2u; let uf = ${sg < 0 ? '-' : ''}select(0.5 * (v.${a} + vj.${a}), vj.${a}, vent) * P.sc; let cf = 0.5 * (1.0 - abs(uf)); var sf: vec2f; div += uf;
      if (uf >= 0.0) { var b = s; let k = i + ${u32(-o)}; if (kindOf(cells[k]) != 1u) { b = sin0[k]; } sf = s + cf * mc(s - b, sj - s); }
      else { var b = sj; if (kindOf(cj) == 0u) { let k = i + ${u32(2 * o)}; if (kindOf(cells[k]) != 1u) { b = sin0[k]; } } sf = sj - cf * mc(sj - s, b - sj); }
      let al = select(min((P.alpha0 + P.invPrt * 0.5 * (v.w + vj.w)) * P.sc, 0.12), 0.0, vent); d -= uf * (sf - ref0) + al * (s - sj);
    } }`; })).join('')}
  let th = s - ref0; var o = s + d + th * div + q - vec2f(P.fixT, P.fixS) * abs(th); let mi = matOf(fl);
  if (mi != 0u) { o += vec2f(mats[mi + 6u], mats[mi + 7u]) * P.sc; o += clamp(vec2f(mats[mi + 9u], mats[mi + 11u]) * P.sc, vec2f(0.0), vec2f(1.0)) * (vec2f(mats[mi + 8u], mats[mi + 10u]) - o); }
  sout[i] = vec2f(clamp(o.x, P.tMin, P.tMax), max(o.y, 0.0));
}
`;

// ---------- housekeeping passes ----------
// The two cells a diagonal step squeezes between. When both are solid the step is blocked too,
// or air would leak through the corners of a sheet one cell thick.
const corners = (g, q) => (C[q].filter(v => v).length < 2 ? [] : C[q].map((v, a) => v * [1, g.nx, g.nx * g.ny][a]).filter(v => v));
const PREP = (g) => HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> raw: array<u32>;
@group(0) @binding(2) var<storage, read_write> cells: array<u32>;
${ENTRY} {
  _ = P.n; let i = at(wg, nwg, lid); if (i >= N) { return; }
  let c = raw[i]; if (kindOf(c) != 0u) { cells[i] = c & 0xfffc0000u; return; } var b = c & 0xffe00000u;
${QS.map(q => `  { let k = (raw[i + ${u32(-offset(g, q))}] >> 18u) & 7u; if ((k & 3u) == 1u${corners(g, q).length ? ` || (${corners(g, q).map(o => `((raw[i + ${u32(-o)}] >> 18u) & 3u) == 1u`).join(' && ')})` : ''}) { b |= ${1 << (q - 1)}u; } else if (k == 7u) { b |= ${((1 << (q - 1)) | 0x100000) >>> 0}u; } }`).join('\n')}
  cells[i] = b;
}
`;
const INIT = (g) => HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> vel: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> f: array<f32>;
${ENTRY} {
  _ = P.n; let i = at(wg, nwg, lid); if (i >= N) { return; } let u = vel[i].xyz; let uu = 1.5 * dot(u, u);
  f[i] = ${num(-1 / 3)} * uu;
${QS.map(q => `  { let cu = ${dotc(C[q], 'u')}; f[${q * g.n}u + i] = ${num(wt(q))} * (3.0 * cu + 4.5 * cu * cu - uu); }`).join('\n')}
}
`;
const PROBE = (g) => HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> vel: array<vec4f>;
@group(0) @binding(2) var<storage, read> prs: array<f32>;
@group(0) @binding(3) var<storage, read> s: array<vec2f>;
@group(0) @binding(4) var<storage, read> list: array<u32>;
@group(0) @binding(5) var<storage, read_write> o: array<vec4f>;
${ENTRY} { let k = at(wg, nwg, lid); if (k >= arrayLength(&list)) { return; } let i = list[k]; let v = vel[i]; o[2u * k] = vec4f(v.xyz * P.velScale, prs[i]); o[2u * k + 1u] = vec4f(s[i], v.w, 0.0); }
`;
const TOTAL = (g) => HEAD(g) + /* wgsl */`
@group(0) @binding(1) var<storage, read> vel: array<vec4f>;
@group(0) @binding(2) var<storage, read> s: array<vec2f>;
@group(0) @binding(3) var<storage, read> cells: array<u32>;
@group(0) @binding(4) var<storage, read_write> o: array<vec4f>;
${ENTRY} {
  let k = at(wg, nwg, lid); if (k * ${GROUP}u >= N) { return; } var a = vec4f(0.0); var b = vec4f(0.0);
  for (var i = k * ${GROUP}u; i < min(N, (k + 1u) * ${GROUP}u); i++) {
    if (kindOf(cells[i]) != 0u) { continue; } let v = vel[i].xyz; let th = s[i].x - P.tRef; var dv = 0.0;
${[['x', 1], ['y', g.nx], ['z', g.nx * g.ny]].map(([a, st]) => `    { let ku = kindOf(cells[i + ${st}u]); let kd = kindOf(cells[i - ${st}u]); let u = vel[i + ${st}u].${a}; let w = vel[i - ${st}u].${a}; if (ku != 1u) { dv += select(0.5 * (v.${a} + u), u, ku == 2u); } if (kd != 1u) { dv -= select(0.5 * (v.${a} + w), w, kd == 2u); } }`).join('\n')}
    a += vec4f(th, s[i].y, 1.0, dot(v, v)); b += vec4f(abs(th), th * dv, s[i].y * dv, 0.0);
  }
  o[2u * k] = a; o[2u * k + 1u] = b;
}
`;
// what the links of a body take from the air, with the same loads and walls as the next step will use
const FORCE = (g) => HEAD(g) + WALLFN + /* wgsl */`
@group(0) @binding(1) var<storage, read> fin: array<f32>;
@group(0) @binding(2) var<storage, read> cells: array<u32>;
@group(0) @binding(3) var<storage, read> mats: array<f32>;
@group(0) @binding(4) var<storage, read> vel: array<vec4f>;
@group(0) @binding(5) var<storage, read> prs: array<f32>;
@group(0) @binding(6) var<storage, read> nrm: array<u32>;
@group(0) @binding(7) var<storage, read> list: array<vec2u>;
@group(0) @binding(8) var<storage, read_write> o: array<vec4f>;
fn take(i: u32, b: u32) -> vec3f {
  let fl = cells[i]; let mi = matOf(fl); var wv = vec3f(0.0); if (mi != 0u) { wv = vec3f(mats[mi + 12u], mats[mi + 13u], mats[mi + 14u]); } var p = vec3f(0.0);
${LOADS(g)}
${QS.map(q => `  let was${q} = h${q}; if (${ON(q)}) { h${q} += ${num(6 * wt(q))} * ${dotc(C[q], 'wv')}; }`).join('\n')}
${WALLS(g)}
${QS.map(q => `  if ((b & ${1 << (q - 1)}u) != 0u) { p -= (h${q} + was${q}) * ${vec(C[q])}; }`).join('\n')}
  return p;
}
${ENTRY} { let k = at(wg, nwg, lid); if (k * ${LIST}u >= arrayLength(&list)) { return; } var p = vec3f(0.0); for (var e = k * ${LIST}u; e < (k + 1u) * ${LIST}u; e++) { let l = list[e]; if (l.y != 0u) { p += take(l.x, l.y); } } o[k] = vec4f(p, 0.0); }
`;

// ---------- opening the graphics card ----------
export async function openGPU(instance = null) {
  const gpu = instance || globalThis.navigator?.gpu; if (!gpu) throw new Error('This window has no WebGPU. Update Microsoft Edge (or Chrome) and your graphics driver.');
  const adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' }); if (!adapter) throw new Error('No graphics card was offered to WebGPU. Update your graphics driver.');
  const L = adapter.limits, device = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize: L.maxStorageBufferBindingSize, maxBufferSize: L.maxBufferSize, maxComputeWorkgroupsPerDimension: L.maxComputeWorkgroupsPerDimension } });
  const i = adapter.info || {}, name = [i.vendor, i.architecture, i.description].filter(Boolean).join(' ') || 'Graphics card';
  return { adapter, device, name, maxCells: Math.floor(Math.min(Number(L.maxStorageBufferBindingSize), Number(L.maxBufferSize)) / (19 * 4)), software: /swiftshader|llvmpipe|basic render|software/i.test(name) };
}

export class Flow {
  // opts: uChar (fastest air expected, m/s), uLb, dt, cs, nu, alpha, gravity, prt, stir, stirTime, slip, scEvery, tMin, tMax
  constructor(gpu, grid, opts = {}) {
    const d = this.device = gpu.device, { nx, ny, nz, dx } = grid, n = this.n = nx * ny * nz; this.grid = grid; const g = this.g = { nx, ny, nz, n };
    const dt = this.dt = opts.dt || (opts.uLb || 0.08) * dx / opts.uChar, cs = opts.cs ?? 0.16; this.velScale = dx / dt; this.scEvery = opts.scEvery || 2; this.T0 = grid.T0 ?? 20; this.hK = dt * this.scEvery / (AIR.rho * AIR.cp * dx); this.fix = [0, 0]; this.tick = 0;
    this.params = { nx, ny, nz, n, tau0: 0.5 + 3 * Math.max((opts.nu ?? AIR.nu) * dt / (dx * dx), 1e-6), smag: 18 * Math.SQRT2 * cs * cs, buoy: (opts.gravity ?? AIR.g) * dt * dt / dx, tRef: this.T0, alpha0: (opts.alpha ?? AIR.alpha) * dt / (dx * dx), invPrt: 1 / (opts.prt || 0.6), uMax: 0.3, sc: this.scEvery, hK: this.hK, velScale: this.velScale, tMin: opts.tMin ?? -60, tMax: opts.tMax ?? 1500, stir: opts.stir ?? 0.4, slip: opts.slip ?? 1 };
    this.tickSteps = Math.max(8, Math.round((opts.stirTime || 0.05) / dt)); this.steps = 0; this.fa = 0; this.sa = 0;
    const U = GPUBufferUsage, S = U.STORAGE | U.COPY_DST | U.COPY_SRC; this.all = []; const mk = this.mk = (size, usage = S) => { const b = d.createBuffer({ size: Math.max(16, Math.ceil(size / 16) * 16), usage }); this.all.push(b); return b; };
    this.f = [mk(19 * n * 4), mk(19 * n * 4)]; this.s = [mk(8 * n), mk(8 * n)]; this.vel = mk(16 * n); this.prs = mk(4 * n); this.cells = mk(4 * n); this.raw = mk(4 * n); this.nrm = mk(4 * n); this.mats = mk(grid.mats.length * 4); this.pb = mk(96, U.UNIFORM | U.COPY_DST);
    const made = gpu.pipes ||= new Map(), pipe = this.pipe = (code) => { let p = made.get(code); if (!p) { p = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code }), entryPoint: 'main' } }); made.set(code, p); if (made.size > 48) made.delete(made.keys().next().value); } return p; }, bind = this.bind = (p, ...b) => d.createBindGroup({ layout: p.getBindGroupLayout(0), entries: [this.pb, ...b].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    this.cF = pipe(FLUID(g)); this.cS = pipe(SCALAR(g)); this.cP = pipe(PREP(g)); this.cI = pipe(INIT(g)); this.cT = pipe(TOTAL(g));
    this.bF = [0, 1].map(a => [0, 1].map(b => bind(this.cF, this.f[a], this.f[1 - a], this.cells, this.mats, this.s[b], this.vel, this.prs, this.nrm))); this.bS = [0, 1].map(b => bind(this.cS, this.s[b], this.s[1 - b], this.cells, this.mats, this.vel));
    this.lim = Number(d.limits.maxComputeWorkgroupsPerDimension); this.groups = this.grp(n); this.pools = new Map();
    if (grid.nrm) d.queue.writeBuffer(this.nrm, 0, grid.nrm); this.setMats(grid.mats); this.writeParams(); this.setCells(grid.cells); this.reset();
  }
  grp(count) { const k = Math.ceil(count / WG); return k <= this.lim ? [k, 1] : [this.lim, Math.ceil(k / this.lim)]; }
  get time() { return this.steps * this.dt; }
  run(pipe, bg, groups) { const e = this.device.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(pipe); p.setBindGroup(0, bg); p.dispatchWorkgroups(...groups); p.end(); this.device.queue.submit([e.finish()]); }
  setMats(m) { this.device.queue.writeBuffer(this.mats, 0, m); }
  setCells(c) { this.device.queue.writeBuffer(this.raw, 0, c); this.run(this.cP, this.bP ||= this.bind(this.cP, this.raw, this.cells), this.groups); }
  writeParams() { const p = this.params, b = new ArrayBuffer(96), i = new Int32Array(b), v = new Float32Array(b); i.set([p.nx, p.ny, p.nz, p.n]); v.set([p.tau0, p.smag, p.buoy, p.tRef, p.alpha0, p.invPrt, p.uMax, p.sc, p.hK, p.velScale, p.tMin, p.tMax, ...this.fix], 4); i[18] = this.tick; v[19] = p.stir; v[20] = p.slip; this.device.queue.writeBuffer(this.pb, 0, b); }

  reset() {
    const d = this.device, g = this.grid, n = this.n, e = d.createCommandEncoder(); for (const b of [...this.f, this.vel, this.prs]) e.clearBuffer(b); d.queue.submit([e.finish()]); this.steps = 0; this.fa = 0; this.sa = 0; this.tick = 0; this.fix = [0, 0]; this.writeParams();
    const M = 1 << 20, buf = new Float32Array(2 * Math.min(M, n)); // in pieces, to keep big rooms out of main memory
    for (let o = 0; o < n; o += M) { const m = Math.min(M, n - o); for (let k = 0; k < m; k++) { buf[2 * k] = g.T ? g.T[o + k] : this.T0; buf[2 * k + 1] = g.S ? g.S[o + k] : 0; } for (const s of this.s) d.queue.writeBuffer(s, o * 8, buf, 0, 2 * m); }
    if (g.u0) {
      const fn = typeof g.u0 === 'function' ? g.u0 : null, inv = 1 / this.velScale, sz = g.nx * g.ny, u = fn ? null : g.u0.map(v => v * inv), v4 = new Float32Array(4 * Math.min(M, n));
      for (let o = 0; o < n; o += M) { const m = Math.min(M, n - o); v4.fill(0); for (let k = 0; k < m; k++) { const c = o + k; if (((g.cells[c] >>> 18) & 3) === KIND.SOLID) continue; const w = fn ? fn(c % g.nx, Math.floor(c / g.nx) % g.ny, Math.floor(c / sz)).map(q => q * inv) : u; v4[4 * k] = w[0]; v4[4 * k + 1] = w[1]; v4[4 * k + 2] = w[2]; } d.queue.writeBuffer(this.vel, o * 16, v4, 0, 4 * m); }
      this.run(this.cI, this.bI ||= this.bind(this.cI, this.vel, this.f[0]), this.groups);
    }
  }

  step(count) {
    while (count > 0) {
      const tick = Math.floor(this.steps / this.tickSteps), m = Math.min(count, (tick + 1) * this.tickSteps - this.steps); if (tick !== this.tick) { this.tick = tick; this.writeParams(); }
      const e = this.device.createCommandEncoder(), p = e.beginComputePass();
      for (let k = 0; k < m; k++) {
        p.setPipeline(this.cF); p.setBindGroup(0, this.bF[this.fa][this.sa]); p.dispatchWorkgroups(...this.groups); this.fa ^= 1; this.steps++;
        if (this.steps % this.scEvery === 0) { p.setPipeline(this.cS); p.setBindGroup(0, this.bS[this.sa]); p.dispatchWorkgroups(...this.groups); this.sa ^= 1; }
      }
      p.end(); this.device.queue.submit([e.finish()]); count -= m;
    }
  }
  async done() { await this.device.queue.onSubmittedWorkDone(); }

  // run a small pass and bring its output back
  async fetch(key, pipe, bg, groups, src, bytes) {
    let pool = this.pools.get(key); if (!pool) this.pools.set(key, pool = []); const rb = pool.pop() || this.mk(bytes, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST);
    const e = this.device.createCommandEncoder(), p = e.beginComputePass(); p.setPipeline(pipe); p.setBindGroup(0, bg); p.dispatchWorkgroups(...groups); p.end(); e.copyBufferToBuffer(src, 0, rb, 0, bytes); this.device.queue.submit([e.finish()]);
    await rb.mapAsync(GPUMapMode.READ, 0, bytes); const out = new Float32Array(rb.getMappedRange(0, bytes).slice(0)); rb.unmap(); pool.push(rb); return out;
  }
  // -> async () => eight numbers per cell: air x, y, z (m/s), squeeze, temperature (C), smoke, turbulence, 0
  makeProbe(list) {
    const L = list instanceof Uint32Array ? list : Uint32Array.from(list), P = this.cR ||= this.pipe(PROBE(this.g)), lb = this.mk(L.byteLength), o = this.mk(L.length * 32); this.device.queue.writeBuffer(lb, 0, L);
    const lbind = { buffer: lb, offset: 0, size: L.byteLength }, bg = [0, 1].map(s => this.device.createBindGroup({ layout: P.getBindGroupLayout(0), entries: [this.pb, this.vel, this.prs, this.s[s], null, o].map((b, k) => ({ binding: k, resource: k === 4 ? lbind : { buffer: b } })) })), key = 'probe' + this.pools.size, gr = this.grp(L.length);
    return () => this.fetch(key, P, bg[this.sa], gr, o, L.length * 32);
  }
  async totals() {
    const k = Math.ceil(this.n / GROUP), o = this.to ||= this.mk(k * 32); this.bT ||= [0, 1].map(s => this.bind(this.cT, this.vel, this.s[s], this.cells, o)); const d = await this.fetch('total', this.cT, this.bT[this.sa], this.grp(k), o, k * 32), t = new Float64Array(8); for (let i = 0; i < d.length; i += 8) for (let a = 0; a < 8; a++) t[a] += d[i + a];
    return { heat: t[0], smoke: t[1], cells: t[2], ke: t[3], absHeat: t[4], gainHeat: t[5], gainSmoke: t[6] };
  }
  // The lattice air is very slightly squeezable, which would quietly make or lose heat where
  // warm air speeds up. Measure that and take it back out, so the heat always adds up.
  async balance() { const t = await this.totals(), lim = (v) => Math.max(-0.01, Math.min(0.01, v)); this.fix = [t.absHeat > 1e-6 ? lim(this.scEvery * t.gainHeat / t.absHeat) : 0, t.smoke > 1e-9 ? lim(this.scEvery * t.gainSmoke / t.smoke) : 0]; this.writeParams(); }

  // newtons on each body: [[fx, fy, fz], ...]
  async forcesNow() {
    const g = this.grid; if (!g.forceList?.length) return [];
    if (!this.cM) { this.cM = this.pipe(FORCE(this.g)); this.lb = this.mk(g.forceList.byteLength); this.device.queue.writeBuffer(this.lb, 0, g.forceList); this.fk = g.forceList.length / 2 / LIST; this.fo = this.mk(this.fk * 16); this.bM = [0, 1].map(a => this.bind(this.cM, this.f[a], this.cells, this.mats, this.vel, this.prs, this.nrm, this.lb, this.fo)); }
    const d = await this.fetch('force', this.cM, this.bM[this.fa], this.grp(this.fk), this.fo, this.fk * 16), k = AIR.rho * g.dx ** 4 / this.dt ** 2;
    return g.bodies.map(b => { const o = [0, 0, 0]; for (let e = b.start / LIST; e < b.end / LIST; e++) for (let a = 0; a < 3; a++) o[a] += d[4 * e + a]; return o.map(v => v * k); });
  }
  // averaged over two steps: lattice air flickers very slightly between odd and even ones
  async forces() { const a = await this.forcesNow(); if (!a.length) return a; this.step(1); await this.done(); const b = await this.forcesNow(); return a.map((F, i) => F.map((v, c) => 0.5 * (v + b[i][c]))); }

  destroy() { for (const b of this.all) b.destroy(); this.all = []; }
}

// ---------- preparing cells ----------
// The air links that touch each measured body. list: pairs [cell, link bits], each body padded to whole blocks of 64.
export function buildForceList(nx, ny, nz, cells, solidOf, nBodies) {
  const off = QS.map(q => C[q][0] + nx * (C[q][1] + ny * C[q][2])), L = Array.from({ length: nBodies }, () => []), n = nx * ny * nz, sz = nx * ny;
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1, c = 1 + nx * (y + ny * z); x < nx - 1; x++, c++) {
    if ((cells[c] >>> 18) & 3) continue; let seen = null; for (let k = 0; k < 18; k++) { const b = solidOf[c - off[k]]; if (b && b <= nBodies && ((cells[c - off[k]] >>> 18) & 3) === KIND.SOLID) { seen ||= new Map(); seen.set(b, (seen.get(b) || 0) | (1 << k)); } }
    if (seen) for (const [b, m] of seen) L[b - 1].push(c, m);
  }
  void n; void sz; const bodies = []; let at = 0; for (const l of L) { const e = Math.ceil(l.length / 2 / LIST) * LIST; bodies.push({ start: at, end: at + e }); at += e; }
  const list = new Uint32Array(Math.max(1, at) * 2); L.forEach((l, i) => list.set(l, bodies[i].start * 2)); return { list: at ? list : new Uint32Array(0), bodies };
}

// Which wall cells sit on a smooth stretch of surface (bit 31), and for bodies in the wind the
// direction and distance of their true surface, worked out from how the solid cells around each
// one are spread. Where the direction turns sharply within a couple of cells there is an edge:
// those cells stay no-slip, so the air lets go there as it does in life.
const BALL = (() => { const R = 2.5, o = []; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let c = -3; c <= 3; c++) { const r = Math.hypot(a, b, c); if (r > 0 && r < R + 0.5) o.push([a, b, c, Math.min(1, R + 0.5 - r)]); } return o; })(); // soft rim: steadier answers from few cells
const HOW_SOLID = (() => { // weight of a flat wall at distance d, averaged over the ways it can lie across the grid
  const K = 96, out = new Float64Array(K + 1), dirs = [[1, 0, 0], [1, 1, 0], [1, 1, 1], [2, 1, 0], [2, 1, 1], [3, 1, 2], [3, 2, 1], [5, 1, 1], [4, 3, 1]].map(d => { const l = Math.hypot(...d); return d.map(v => v / l); });
  for (let k = 0; k <= K; k++) for (const u of dirs) for (const b of BALL) out[k] += b[3] * Math.max(0, Math.min(1, b[0] * u[0] + b[1] * u[1] + b[2] * u[2] - 3 * k / K + 0.5)) / dirs.length; return out;
})();
function wallDistance(s) { const K = HOW_SOLID.length - 1; let k = 0; while (k < K - 1 && HOW_SOLID[k + 1] > s) k++; return (k + Math.max(0, Math.min(1, (HOW_SOLID[k] - s) / Math.max(HOW_SOLID[k] - HOW_SOLID[k + 1], 1e-9)))) / K * 3; }

export function markSmooth(nx, ny, nz, cells, { limit = 0.72, body = null } = {}) {
  const sy = nx, sz = nx * ny, n = sz * nz, solid = new Uint8Array(n); for (let c = 0; c < n; c++) solid[c] = ((cells[c] >>> 18) & 3) === KIND.SOLID ? 1 : 0;
  const link = QS.map(q => C[q][0] + sy * C[q][1] + sz * C[q][2]), id = new Int32Array(n), W = []; // wall cells: index
  for (let z = 1; z < nz - 1; z++) for (let y = 1; y < ny - 1; y++) for (let x = 1, c = 1 + sy * y + sz * z; x < nx - 1; x++, c++) { if ((cells[c] >>> 18) & 3) continue; for (let k = 0; k < 18; k++) if (solid[c - link[k]]) { W.push(c); id[c] = W.length; break; } }
  const m = W.length, N = new Float32Array(3 * m), S = new Float32Array(m), own = new Uint8Array(m), clamp = (v, h) => (v < 0 ? 0 : v > h ? h : v);
  for (let w = 0; w < m; w++) {
    const c = W[w], x = c % nx, y = Math.floor(c / nx) % ny, z = Math.floor(c / sz), safe = x > 2 && y > 2 && z > 2 && x < nx - 3 && y < ny - 3 && z < nz - 3; let s = 0, a = 0, b = 0, d = 0, mine = body !== null;
    for (const o of BALL) { const i = safe ? c + o[0] + sy * o[1] + sz * o[2] : clamp(x + o[0], nx - 1) + sy * clamp(y + o[1], ny - 1) + sz * clamp(z + o[2], nz - 1); if (!solid[i]) continue; s += o[3]; a -= o[3] * o[0]; b -= o[3] * o[1]; d -= o[3] * o[2]; if (mine && !body(i)) mine = false; }
    const l = Math.hypot(a, b, d) || 1; N[3 * w] = a / l; N[3 * w + 1] = b / l; N[3 * w + 2] = d / l; S[w] = l < 0.25 * s ? -1 : s; own[w] = mine ? 1 : 0; // -1: squeezed between surfaces, no one direction
  }
  const near = []; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) if ((a || b || c) && a * a + b * b + c * c <= 5) near.push([a, b, c]);
  const nrm = body ? new Uint32Array(n) : null; let curved = 0, smooth = 0;
  for (let w = 0; w < m; w++) {
    if (S[w] < 0) continue; const c = W[w], x = c % nx, y = Math.floor(c / nx) % ny, z = Math.floor(c / sz), a = N[3 * w], b = N[3 * w + 1], d = N[3 * w + 2]; let low = 1, bend = 0, bw = 0;
    for (const o of near) { const X = x + o[0], Y = y + o[1], Z = z + o[2]; if (X < 0 || Y < 0 || Z < 0 || X >= nx || Y >= ny || Z >= nz) continue; const v = id[X + sy * Y + sz * Z] - 1; if (v < 0 || S[v] < 0) continue; const dn = N[3 * v] * a + N[3 * v + 1] * b + N[3 * v + 2] * d; if (dn < low) low = dn; const h = o[0] * a + o[1] * b + o[2] * d, t = o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - h * h; if (t > 0.5 && Math.abs(h) < 1.2) { bend += (N[3 * v] - a) * (o[0] - h * a) + (N[3 * v + 1] - b) * (o[1] - h * b) + (N[3 * v + 2] - d) * (o[2] - h * d); bw += t; } }
    if (low < limit) continue; smooth++; cells[c] = (cells[c] | 0x80000000) >>> 0; if (!own[w]) continue;
    const turn = bw > 0 ? Math.max(-0.3, Math.min(0.3, bend / bw)) : 0, top = Math.max(Math.abs(a), Math.abs(b), Math.abs(d)); if (top > 0.9995 && Math.abs(turn) < 0.004) continue; // flat and square to the grid: the plain wall is already exact
    const dist = Math.max(0.03, Math.min(1.95, wallDistance(S[w]) - BEND * turn)), q = [a, b, d].map(v => Math.round(v * 127) & 255);
    nrm[c] = (q[0] | (q[1] << 8) | (q[2] << 16) | (Math.max(1, Math.min(255, Math.round(dist * 128))) << 24)) >>> 0; curved++;
  }
  return { nrm, wall: m, smooth, curved };
}
const BEND = 1.6; // a bulging surface fills less of the ball than a flat one at the same distance
