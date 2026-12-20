// Draws a side of the clip in 3D on the graphics card: the room and the things in
// it, the air of the whole room as coloured haze with particles riding the flow, or one
// sheet cut through it, smoke, and pressure painted on surfaces. Returns plain pixels, which
// frame.js lays out with titles and numbers.

import { KIND } from './flow.js';

const SHADOW = 2048, TRAIL = 14;

// ---------- colour scales ----------
export const SCALES = {
  heat: ['#0b1d5c', '#1f4fb8', '#3fa0d8', '#b9dfe0', '#f9d65c', '#f58a2c', '#d92f27', '#7d0f1d'],
  ember: ['#07060f', '#2b1055', '#78206b', '#c43c4e', '#f1762b', '#fbbd3c', '#fff6c4'],
  ice: ['#f7fbff', '#bfe3f5', '#6bbfe8', '#2f86cf', '#1a4fa3', '#0d2a66', '#06133a'],
  speed: ['#0c1030', '#1d3f8f', '#1f8fb5', '#36c58a', '#b7e04a', '#fbc02d', '#f4692b', '#b5122b'],
  smoke: ['#20242c', '#5a606b', '#9aa0ab', '#d5d9df', '#ffffff'],
  toxic: ['#10160c', '#2f4a14', '#6f9a1a', '#b9d936', '#f1f7a0'],
  pressure: ['#1b2f8a', '#3f7fd0', '#a9d0ea', '#f4f4f0', '#f7c08a', '#e0603a', '#8e1230'],
};
const toLin = (v) => Math.pow(v / 255, 2.2);
const hexRGB = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export function scaleLUT(name, n = 256) {
  const st = (SCALES[name] || SCALES.heat).map(hexRGB), out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { const t = i / (n - 1) * (st.length - 1), k = Math.min(st.length - 2, Math.floor(t)), f = t - k; for (let c = 0; c < 3; c++) out[4 * i + c] = Math.round(st[k][c] + f * (st[k + 1][c] - st[k][c])); out[4 * i + 3] = 255; }
  return out;
}

const VIEW = /* wgsl */`
struct View {
  vp: mat4x4f, inv: mat4x4f, lightVP: mat4x4f,
  eye: vec4f,      // xyz, 1 = perspective
  light: vec4f,    // direction to the light, strength
  clip: vec4f,     // plane: hide where dot(n, p) > w
  dim: vec4f,      // domain size in metres, cell size
  range: vec4f,    // field: 0 heat 1 smoke 2 speed 3 pressure; min, max, opacity
  look: vec4f,     // volume density, streak width (pixels), seconds, clip on
  size: vec4f,     // pixels w, h, ambient, 1 = there is simulated air
  bg: vec4f,       // background colour (linear)
  still: vec4f,    // field value of untouched air, which stays clear in the haze; metres over which the air fades at the edge of what is simulated (0 in rooms); value of untouched air outside the room
  plane: vec4f,    // slice axis, position, spacing of floor grid, floor kind
  lo: vec4f, hi: vec4f, // the room inside the box that is simulated
};
@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var lin: sampler;
@group(0) @binding(2) var field: texture_3d<f32>;
@group(0) @binding(3) var lut: texture_2d<f32>;
@group(0) @binding(4) var extra: texture_3d<f32>;
fn texAt(p: vec3f) -> vec4f { return textureSampleLevel(field, lin, (p / V.dim.w + 1.0) / vec3f(textureDimensions(field)), 0.0); }
fn extraAt(p: vec3f) -> vec4f { return textureSampleLevel(extra, lin, (p / V.dim.w + 1.0) / vec3f(textureDimensions(extra)), 0.0); }
fn scaleCol(t: f32) -> vec3f { return pow(textureSampleLevel(lut, lin, vec2f(clamp(t, 0.0, 1.0) * 0.996 + 0.002, 0.5), 0.0).rgb, vec3f(2.2)); }
fn fieldValue(s: vec4f) -> f32 { return select(select(s.b, s.g, V.range.x < 1.5), s.r, V.range.x < 0.5) / max(s.a, 1e-3); }
fn tone(c: vec3f) -> vec3f { let x = c * 1.05; return pow(clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0)), vec3f(1.0 / 2.2)); }
fn untone(c: vec3f) -> vec3f { return pow(c, vec3f(1.0 / 2.2)); }
`;

// how thick and what colour the haze is at a point: clear where the air is untouched
const HAZE = /* wgsl */`
fn edge(p: vec3f) -> f32 { let e = min(min(p.x, V.dim.x - p.x), min(min(p.z, V.dim.z - p.z), V.dim.y - p.y)); return select(smoothstep(0.0, 1.0, e / max(V.still.y, 1e-3)), 1.0, V.still.y <= 0.0); }
fn hazeAt(p: vec3f, f: vec4f) -> vec4f {
  if (V.range.x > 2.5) { let x = extraAt(p); let w = x.g / max(x.a, 1e-3); return vec4f(scaleCol(0.5 + 0.5 * w), edge(p) * smoothstep(0.35, 0.9, w)); }
  let u = (fieldValue(f) - V.range.y) / (V.range.z - V.range.y); let outside = any(p < V.lo.xyz) || any(p > V.hi.xyz); let z0 = clamp((select(V.still.x, V.still.z, outside) - V.range.y) / (V.range.z - V.range.y), 0.0, 1.0);
  let dev = abs(u - z0) / max(max(z0, 1.0 - z0), 1e-3); return vec4f(scaleCol(u), edge(p) * smoothstep(0.03, 0.9, dev) * (0.35 + 0.9 * min(dev, 1.5)));
}
`;
const PACK = /* wgsl */`
struct P { nx: u32, ny: u32, nz: u32, want: u32, velScale: f32, tRef: f32, toPa: f32, mixp: f32, uRef: f32, p0: f32, p1: f32, p2: f32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> vel: array<vec4f>;
@group(0) @binding(2) var<storage, read> sc: array<vec2f>;
@group(0) @binding(3) var<storage, read> cells: array<u32>;
@group(0) @binding(4) var outT: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= p.nx || g.y >= p.ny || g.z >= p.nz) { return; }
  let i = g.x + p.nx * (g.y + p.ny * g.z);
  if (((cells[i] >> 18u) & 3u) == ${KIND.SOLID}u) { textureStore(outT, g, vec4f(0.0)); return; }
  textureStore(outT, g, vec4f(sc[i].x - p.tRef, sc[i].y, length(vel[i].xyz) * p.velScale, 1.0));
}
`;
const PACK2 = /* wgsl */`
struct P { nx: u32, ny: u32, nz: u32, want: u32, velScale: f32, tRef: f32, toPa: f32, mixp: f32, uRef: f32, p0: f32, p1: f32, p2: f32 };
@group(0) @binding(0) var<uniform> p: P;
@group(0) @binding(1) var<storage, read> vel: array<vec4f>;
@group(0) @binding(2) var<storage, read> prs: array<f32>;
@group(0) @binding(3) var<storage, read> cells: array<u32>;
@group(0) @binding(4) var<storage, read_write> avg: array<vec2f>;
@group(0) @binding(5) var outT: texture_storage_3d<rgba16float, write>;
@compute @workgroup_size(4, 4, 4)
fn main(@builtin(global_invocation_id) g: vec3u) {
  if (g.x >= p.nx || g.y >= p.ny || g.z >= p.nz) { return; }
  let i = g.x + p.nx * (g.y + p.ny * g.z);
  if (((cells[i] >> 18u) & 3u) == ${KIND.SOLID}u) { textureStore(outT, g, vec4f(0.0)); return; }
  let v = vel[i].xyz * p.velScale; let pa = prs[i] * p.toPa; let q = 0.6 * p.uRef * p.uRef;
  // pressure coefficient, and how much push the air has lost (the wake)
  let now = vec2f(pa / q, 1.0 - (pa + 0.6 * dot(v, v)) / q);
  let a = mix(avg[i], now, p.mixp); avg[i] = a;
  textureStore(outT, g, vec4f(a, 0.0, 1.0));
}
`;

const MESH = VIEW + /* wgsl */`
@group(1) @binding(0) var shadowMap: texture_depth_2d;
@group(1) @binding(1) var shadowS: sampler_comparison;
struct VO { @builtin(position) pos: vec4f, @location(0) w: vec3f, @location(1) n: vec3f, @location(2) c: vec4f };
@vertex fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) c: vec4f) -> VO { var o: VO; o.pos = V.vp * vec4f(p, 1.0); o.w = p; o.n = n; o.c = c; return o; }
fn shadow(p: vec3f, n: vec3f) -> f32 {
  let q = V.lightVP * vec4f(p + n * 0.006 * length(V.dim.xyz), 1.0); let uv = q.xy * vec2f(0.5, -0.5) + 0.5; var s = 0.0;
  for (var i = -1; i <= 1; i++) { for (var j = -1; j <= 1; j++) { s += textureSampleCompareLevel(shadowMap, shadowS, uv + vec2f(f32(i), f32(j)) * 1.4 / ${SHADOW}.0, q.z - 0.0012); } }
  return select(s / 9.0, 1.0, any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)));
}
// light blocked by nearby things, read from the solver's own cells
fn nearby(p: vec3f, n: vec3f) -> f32 {
  if (V.size.w < 0.5) { return 1.0; }
  var o = 0.0; var k = 1.0; let s = max(V.dim.w, 0.02);
  for (var i = 1; i <= 4; i++) { let d = s * (0.8 + 1.5 * f32(i * i) * 0.45); let q = p + n * d; let inside = all(q > vec3f(0.0)) && all(q < V.dim.xyz); let a = select(1.0, texAt(q).a, inside); o += k * (1.0 - a); k *= 0.72; }
  return clamp(1.0 - 0.42 * o, 0.25, 1.0);
}
fn shade(base: vec3f, w: vec3f, n: vec3f, fin: u32) -> vec3f {
  let v = normalize(V.eye.xyz - w); let l = V.light.xyz; let sh = shadow(w, n) * max(dot(n, l), 0.0);
  let sky = mix(vec3f(0.36, 0.33, 0.32), vec3f(0.78, 0.86, 1.0), n.y * 0.5 + 0.5) * V.size.z;
  let fill = 0.22 * max(dot(n, normalize(vec3f(-l.x, 0.25, l.z))), 0.0);
  let ao = nearby(w, n);
  var c = base * (sky * ao + vec3f(1.0, 0.95, 0.86) * V.light.w * sh + fill * vec3f(0.75, 0.85, 1.0));
  let h = normalize(l + v); let fr = pow(1.0 - max(dot(n, v), 0.0), 4.0);
  let shiny = select(select(0.10, 0.5, fin == 2u), 0.9, fin == 1u);
  c += shiny * pow(max(dot(n, h), 0.0), select(24.0, 70.0, fin != 0u)) * sh * vec3f(1.0, 0.97, 0.9) + fr * shiny * 0.28 * sky;
  return c;
}
fn hidden(w: vec3f) -> bool { return V.look.w > 0.5 && dot(V.clip.xyz, w) > V.clip.w; }
@fragment fn fs(i: VO, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  if (hidden(i.w)) { discard; }
  let code = u32(i.c.a * 255.0 + 0.5); let fin = code & 7u; let sheet = (code & 8u) != 0u;
  var n = normalize(i.n); let v = normalize(V.eye.xyz - i.w);
  let base = pow(i.c.rgb, vec3f(2.2));
  if (!front && !sheet) { // looking into a thing that was cut open: show a solid cut face
    if (V.look.w < 0.5) { discard; }
    let stripe = step(0.5, fract((i.pos.x + i.pos.y) / 14.0));
    return vec4f(untone(mix(base * 0.30, base * 0.42, stripe) + 0.02), 1.0);
  }
  if (dot(n, v) < 0.0) { n = -n; }
  if (fin == 3u) { return vec4f(tone(base * 1.6), 1.0); }
  var c = base;
  if (V.range.x > 2.5) { // pressure painted on
    let e = extraAt(i.w + n * 1.3 * V.dim.w); let cp = e.r / max(e.a, 1e-3);
    if (e.a > 0.02) { c = scaleCol((cp - V.range.y) / (V.range.z - V.range.y)); }
  }
  return vec4f(tone(shade(c, i.w, n, fin)), 1.0);
}
@fragment fn fsGlass(i: VO) -> @location(0) vec4f {
  if (hidden(i.w)) { discard; }
  var n = normalize(i.n); let v = normalize(V.eye.xyz - i.w); if (dot(n, v) < 0.0) { n = -n; }
  let fr = pow(1.0 - max(dot(n, v), 0.0), 3.0); let c = shade(pow(i.c.rgb, vec3f(2.2)), i.w, n, 1u);
  return vec4f(tone(c), 0.34 + 0.5 * fr);
}
// floor and ground: plain, boards, tiles, road or grass, with a faint metre grid for scale
@fragment fn fsFloor(i: VO) -> @location(0) vec4f {
  if (hidden(i.w)) { discard; }
  let kind = V.plane.w; let p = i.w.xz; var c = pow(i.c.rgb, vec3f(2.2));
  let fw = max(fwidth(p), vec2f(1e-4));
  if (kind > 0.5 && kind < 1.5) { let b = floor(p.y / 0.14); let k = fract(sin(b * 12.99 + floor((p.x + 0.7 * fract(b * 0.618)) / 1.4) * 78.2) * 43758.5); c *= 0.84 + 0.24 * k; let e = abs(fract(p.y / 0.14 - 0.5) - 0.5) * 0.14; c *= mix(0.72, 1.0, smoothstep(0.0, 0.004 + fw.y, e)); }
  if (kind > 1.5 && kind < 2.5) { let e = abs(fract(p / 0.4 - 0.5) - 0.5) * 0.4; c *= mix(0.78, 1.0, smoothstep(0.0, 0.006 + max(fw.x, fw.y), min(e.x, e.y))); }
  let g = abs(fract(p / V.plane.z - 0.5) - 0.5) * V.plane.z; let line = 1.0 - smoothstep(0.0, 1.2 * max(fw.x, fw.y) + 0.004 * V.plane.z, min(g.x, g.y));
  c = mix(c, c * 1.7 + 0.02, 0.30 * line * select(1.0, 0.0, kind > 0.5 && kind < 2.5));
  let ao = nearby(i.w, vec3f(0.0, 1.0, 0.0)); let sh = shadow(i.w, vec3f(0.0, 1.0, 0.0));
  var o = c * (vec3f(0.78, 0.86, 1.0) * V.size.z * ao + vec3f(1.0, 0.95, 0.86) * V.light.w * sh * V.light.y);
  let d = max(max(-i.w.x, i.w.x - V.dim.x) / max(V.dim.x, 1.0), max(-i.w.z, i.w.z - V.dim.z) / max(V.dim.z, 1.0)); // fade into the background past the simulated air
  let f = 1.0 - smoothstep(0.0, 0.55, d);
  return vec4f(mix(untone(V.bg.rgb), tone(o), f), 1.0);
}
`;
const SHADOWS = VIEW + /* wgsl */`
@vertex fn vs(@location(0) p: vec3f) -> @builtin(position) vec4f { return V.lightVP * vec4f(p, 1.0); }
`;
const BACK = VIEW + /* wgsl */`
struct BO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> BO { var o: BO; let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0; o.pos = vec4f(p, 1.0, 1.0); o.uv = p; return o; }
@fragment fn fs(i: BO) -> @location(0) vec4f { let g = 1.0 + 0.35 * i.uv.y - 0.25 * dot(i.uv, i.uv) * 0.5; return vec4f(untone(V.bg.rgb * g), 1.0); }
`;
const SLICE = VIEW + /* wgsl */`
struct SO { @builtin(position) pos: vec4f, @location(0) w: vec3f };
@vertex fn vs(@location(0) p: vec3f) -> SO { var o: SO; o.pos = V.vp * vec4f(p, 1.0); o.w = p; return o; }
@fragment fn fs(i: SO) -> @location(0) vec4f {
  let s = texAt(i.w); if (s.a < 0.35) { discard; }
  var t: f32; var a = V.range.w;
  if (V.range.x > 2.5) { let e = extraAt(i.w); t = e.g / max(e.a, 1e-3); let c = scaleCol(0.5 + 0.5 * t); return vec4f(untone(c), a * smoothstep(0.1, 0.5, t)); }
  let v = fieldValue(s); t = (v - V.range.y) / (V.range.z - V.range.y);
  let z = clamp(-V.range.y / (V.range.z - V.range.y), 0.0, 1.0); // where "unchanged" sits on the scale
  if (a < 0.995) { let d = abs(clamp(t, 0.0, 1.0) - z) / max(max(z, 1.0 - z), 1e-3); a = a * mix(0.16, 1.0, smoothstep(0.02, 0.35, d)); }
  return vec4f(untone(scaleCol(t)) , a);
}
`;
const VOLUME = VIEW + HAZE + /* wgsl */`
@group(1) @binding(0) var depthT: texture_depth_multisampled_2d;
struct BO { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> BO { var o: BO; let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0; o.pos = vec4f(p, 0.0, 1.0); o.uv = p; return o; }
fn world(uv: vec2f, z: f32) -> vec3f { let q = V.inv * vec4f(uv, z, 1.0); return q.xyz / q.w; }
fn noise(p: vec2f) -> f32 { return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y + 0.1 * V.look.z)); }
@fragment fn fs(i: BO) -> @location(0) vec4f {
  let dims = vec2f(textureDimensions(depthT)); let z = textureLoad(depthT, vec2i(i.pos.xy / V.size.xy * dims), 0);
  let a = world(i.uv, 0.0); let b = world(i.uv, z); let d = normalize(b - a); let far = length(b - a);
  let inv = 1.0 / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6)); let t0 = (vec3f(0.0) - a) * inv; let t1 = (V.dim.xyz - a) * inv;
  let lo = min(t0, t1); let hi = max(t0, t1); var s = max(max(lo.x, max(lo.y, lo.z)), 0.0); var e = min(min(hi.x, min(hi.y, hi.z)), far);
  if (V.look.w > 0.5) { let nd = dot(V.clip.xyz, d); let dist = (V.clip.w - dot(V.clip.xyz, a)) / select(nd, 1e-6, abs(nd) < 1e-6); if (nd > 0.0) { e = min(e, dist); } else { s = max(s, dist); } }
  if (e <= s) { return vec4f(0.0); }
  let N = 88.0; let h = (e - s) / N; let hard = V.range.x; var col = vec3f(0.0); var T = 1.0; var t = s + h * noise(i.pos.xy);
  for (var k = 0; k < 88; k++) {
    let p = a + d * t; t += h; let f = texAt(p); if (f.a < 0.05) { continue; }
    let z = hazeAt(p, f); var c = z.rgb;
    if (hard > 0.5 && hard < 1.5) { // smoke: lit from above, darker where thick
      let l = V.light.xyz; let q = fieldValue(texAt(p + l * 5.0 * V.dim.w)) + fieldValue(texAt(p + l * 12.0 * V.dim.w)); let th = exp(-1.1 * q / max(V.range.z, 1e-6)); c = c * (0.42 + 0.85 * th);
    }
    let al = 1.0 - exp(-z.a * V.look.x * h); col += T * al * c; T *= 1.0 - al; if (T < 0.02) { break; }
  }
  return vec4f(untone(col / max(1.0 - T, 1e-4)), 1.0 - T);
}
`;
const MOVE = /* wgsl */`
struct M { nx: u32, ny: u32, nz: u32, count: u32, dx: f32, velScale: f32, dt: f32, head: f32, axis: f32, plane: f32, seed: f32, life: f32, lo: vec4f, hi: vec4f };
@group(0) @binding(0) var<uniform> m: M;
@group(0) @binding(1) var<storage, read> vel: array<vec4f>;
@group(0) @binding(2) var<storage, read> cells: array<u32>;
@group(0) @binding(3) var<storage, read_write> trail: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> age: array<vec2f>;
fn hash(a: u32) -> u32 { var x = a; x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
fn rnd(a: u32) -> f32 { return f32(hash(a) & 0xffffffu) / 16777216.0; }
fn idx(c: vec3i) -> u32 { return u32(c.x) + m.nx * (u32(c.y) + m.ny * u32(c.z)); }
fn solid(p: vec3f) -> bool { let c = vec3i(floor(p / m.dx)) + 1; if (any(c < vec3i(0)) || any(c >= vec3i(i32(m.nx), i32(m.ny), i32(m.nz)))) { return true; } return ((cells[idx(c)] >> 18u) & 3u) != 0u; }
fn velAt(p: vec3f) -> vec3f {
  let q = p / m.dx + 0.5; let b = vec3i(floor(q)); let f = q - vec3f(b); var u = vec3f(0.0); let d = vec3i(i32(m.nx), i32(m.ny), i32(m.nz)) - 1;
  for (var k = 0; k < 8; k++) { let o = vec3i(k & 1, (k >> 1) & 1, (k >> 2) & 1); let c = clamp(b + o, vec3i(0), d); let w = mix(1.0 - f, f, vec3f(o)); u += w.x * w.y * w.z * vel[idx(c)].xyz; }
  u *= m.velScale; let a = i32(m.axis); if (a >= 0) { u[a] = 0.0; } return u;
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x; if (i >= m.count) { return; }
  let H = ${TRAIL}u; let h0 = u32(m.head); let prev = (h0 + H - 1u) % H; var p = trail[i * H + prev].xyz; var a = age[i];
  a.x += 1.0; var sp = 0.0; var dead = a.x > a.y || a.y <= 0.0;
  if (!dead) {
    let u0 = velAt(p); sp = length(u0); let n = clamp(u32(ceil(sp * m.dt / (1.5 * m.dx))), 1u, 12u); let h = m.dt / f32(n);
    for (var k = 0u; k < n; k++) { let u = velAt(p); p += h * velAt(p + 0.5 * h * u); }
    dead = solid(p) || any(p < m.lo.xyz) || any(p > m.hi.xyz);
  }
  if (dead) {
    let s = hash(i * 7919u + u32(m.seed));
    for (var k = 0u; k < 6u; k++) { p = mix(m.lo.xyz, m.hi.xyz, vec3f(rnd(s + 3u * k), rnd(s + 3u * k + 1u), rnd(s + 3u * k + 2u))); let ax = i32(m.axis); if (ax >= 0) { p[ax] = m.plane; } if (!solid(p)) { break; } }
    a = vec2f(0.0, m.life * (0.5 + rnd(s + 77u))); sp = length(velAt(p));
    for (var k = 0u; k < H; k++) { trail[i * H + k] = vec4f(p, sp); }
  } else { trail[i * H + h0] = vec4f(p, sp); }
  age[i] = a;
}
`;
const STREAK = VIEW + HAZE + /* wgsl */`
@group(1) @binding(0) var<storage, read> trail: array<vec4f>;
@group(1) @binding(1) var<storage, read> age: array<vec2f>;
struct SI { head: f32, speed: f32, bright: f32, tint: f32, depth: f32, solid: f32, p1: f32, p2: f32 };
@group(1) @binding(2) var<uniform> S: SI;
struct SO { @builtin(position) pos: vec4f, @location(0) a: f32, @location(1) v: f32, @location(2) w: vec3f };
// how much of a particle still shows through the haze between it and the camera
fn through(p: vec3f) -> f32 {
  if (V.look.x <= 0.0) { return 1.0; } let d = V.eye.xyz - p; let L = min(length(d), 1.2 * length(V.dim.xyz)); let e = normalize(d); var s = 0.0;
  for (var k = 0; k < 10; k++) { let q = p + e * L * (f32(k) + 0.5) / 10.0; if (any(q < vec3f(0.0)) || any(q > V.dim.xyz)) { break; } let f = texAt(q); if (f.a > 0.05) { s += hazeAt(q, f).a; } }
  return 0.28 + 0.72 * exp(-0.8 * s * V.look.x * L / 10.0);
}
@vertex fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SO {
  let H = ${TRAIL}u; let id = ii / (H - 1u); let k = ii % (H - 1u); let h = u32(S.head);
  let A = trail[id * H + (h + H - k) % H]; let B = trail[id * H + (h + 2u * H - k - 1u) % H];
  let a = V.vp * vec4f(A.xyz, 1.0); let b = V.vp * vec4f(B.xyz, 1.0); let sa = a.xy / a.w * V.size.xy * 0.5; let sb = b.xy / b.w * V.size.xy * 0.5;
  var d = sa - sb; let l = length(d); d = select(vec2f(1.0, 0.0), d / max(l, 1e-4), l > 1e-3); let nrm = vec2f(-d.y, d.x);
  var Q = array<vec2f, 6>(vec2f(0, -1), vec2f(1, -1), vec2f(1, 1), vec2f(0, -1), vec2f(1, 1), vec2f(0, 1)); let q = Q[vi];
  let f = 1.0 - (f32(k) + q.x) / f32(H - 1u); let c = select(a, b, q.x > 0.5); let near = select(1.0, clamp(S.depth / max(c.w, 1e-3), 0.55, 1.7), S.depth > 0.0); let wd = (V.look.y * (0.35 + 0.65 * f) + 1.0) * near; // nearer ones a little bigger
  var o: SO; o.pos = vec4f(c.xy + (nrm * q.y * wd) / (V.size.xy * 0.5) * c.w, c.z - 0.0002 * c.w, c.w); o.v = q.y * wd / near; o.w = select(A.xyz, B.xyz, q.x > 0.5);
  let g = age[id]; let fade = smoothstep(0.0, 6.0, g.x) * smoothstep(0.0, 8.0, g.y - g.x);
  o.a = f * fade * smoothstep(0.02, 0.22, A.w / S.speed) * select(0.0, 1.0, l > 0.02); if (a.w <= 0.0 || b.w <= 0.0) { o.a = 0.0; } o.a *= edge(o.w); if (o.a > 0.01) { o.a *= through(o.w); } return o;
}
fn paint(i: SO) -> vec4f {
  if (V.look.w > 0.5 && dot(V.clip.xyz, i.w) > V.clip.w + 0.02 + 0.5 * V.dim.w) { return vec4f(0.0); } // those on a sheet ride a quarter cell in front of it
  let e = abs(i.v); let core = 1.0 - smoothstep(V.look.y * 0.35, V.look.y * 0.75 + 0.3, e); let halo = 1.0 - smoothstep(V.look.y * 0.5, V.look.y + 1.0, e);
  var c = vec3f(1.0); var a = i.a * S.bright;
  if (S.tint > 0.0) { // the colour of the air it rides in, kept bright; in wind the untouched stream steps back
    let t = (fieldValue(texAt(i.w)) - V.range.y) / (V.range.z - V.range.y); var k = untone(scaleCol(t)); let top = max(k.r, max(k.g, k.b)); k *= max(top, 0.8) / max(top, 0.02); c = mix(c, mix(k, vec3f(1.0), 0.22), S.tint);
    if (V.still.x > 0.0) { let z0 = (V.still.x - V.range.y) / (V.range.z - V.range.y); a *= mix(0.42, 1.0, smoothstep(0.03, 0.22, abs(t - z0))); }
  }
  a = 1.0 - pow(1.0 - clamp(a, 0.0, 0.999), S.solid); // solid 1: as worked out above; 0: gone; large: nothing shows through
  return vec4f(c * mix(0.02, 1.0, core), a * max(core, 0.45 * halo));
}
@fragment fn fs(i: SO) -> @location(0) vec4f { return paint(i); }
`;
// particles inside haze are drawn after it, so they do their own depth test
const STREAK_IN = STREAK + /* wgsl */`
@group(2) @binding(0) var depthT: texture_depth_multisampled_2d;
@fragment fn fsIn(i: SO) -> @location(0) vec4f { if (textureLoad(depthT, vec2i(i.pos.xy), 0) < i.pos.z) { discard; } return paint(i); }
`;

// ---------- matrices (column-major) ----------
const sub = (a, b) => a.map((v, i) => v - b[i]), dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], norm = (a) => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export function m4(a, b) { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[4 * k + r] * b[4 * c + k]; o[4 * c + r] = s; } return o; }
function lookAt(eye, at, up) { const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot3(x, eye), -dot3(y, eye), -dot3(z, eye), 1]); }
const persp = (fy, asp, n, f) => new Float32Array([fy / asp, 0, 0, 0, 0, fy, 0, 0, 0, 0, f / (n - f), -1, 0, 0, n * f / (n - f), 0]);
const ortho = (w, h, n, f) => new Float32Array([2 / w, 0, 0, 0, 0, 2 / h, 0, 0, 0, 0, 1 / (n - f), 0, 0, 0, n / (n - f), 1]);
function invert(m) { const a = Array.from(m), o = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]; for (let i = 0; i < 4; i++) { let p = i; for (let r = i; r < 4; r++) if (Math.abs(a[4 * i + r]) > Math.abs(a[4 * i + p])) p = r; for (const q of [a, o]) for (let c = 0; c < 4; c++) { const t = q[4 * c + i]; q[4 * c + i] = q[4 * c + p]; q[4 * c + p] = t; } const d = a[4 * i + i] || 1e-12; for (const q of [a, o]) for (let c = 0; c < 4; c++) q[4 * c + i] /= d; for (let r = 0; r < 4; r++) if (r !== i) { const f = a[4 * i + r]; for (const q of [a, o]) for (let c = 0; c < 4; c++) q[4 * c + r] -= f * q[4 * c + i]; } } return new Float32Array(o); }

// Camera that frames a box: az 0 looks from the front (+z), 90 from the right; el up.
// lens: 'flat' removes perspective. zoom > 1 is closer. shift moves the picture (fractions).
// One zoom and shift that holds for every camera position in raws (each .raw of a frameCamera result).
export function fitFor(raws, zoom = 1) { const a = raws.reduce((q, r) => [Math.min(q[0], r[0]), Math.max(q[1], r[1]), Math.min(q[2], r[2]), Math.max(q[3], r[3])], [1e9, -1e9, 1e9, -1e9]), s = Math.min(1.93 / (a[1] - a[0]), 1.93 / (a[3] - a[2])) * zoom; return { s, x: -s * (a[0] + a[1]) / 2, y: -s * (a[2] + a[3]) / 2 }; }
// The box ends up as large as fits, centred in the picture. fit: { s, x, y } from fitFor() keeps that steady while the camera drifts.
export function frameCamera(box, w, h, { az = 0, el = 15, lens = 'normal', zoom = 1, at = null, fit = null } = {}) {
  const c = at || box.lo.map((v, i) => (v + box.hi[i]) / 2), A = az * Math.PI / 180, E = el * Math.PI / 180, d = [Math.sin(A) * Math.cos(E), Math.sin(E), Math.cos(A) * Math.cos(E)];
  const up = el > 88 ? [-Math.sin(A), 0, -Math.cos(A)] : [0, 1, 0], z = d, x = norm(cross(up, z)), y = cross(z, x), asp = w / h, fov = (lens === 'flat' ? 0.6 : lens === 'wide' ? 50 : 30) * Math.PI / 180, fy = 1 / Math.tan(fov / 2);
  let dist = 0; const R = []; for (let k = 0; k < 8; k++) { const p = [k & 1 ? box.hi[0] : box.lo[0], k & 2 ? box.hi[1] : box.lo[1], k & 4 ? box.hi[2] : box.lo[2]], q = sub(p, c), px = Math.abs(dot3(q, x)), py = Math.abs(dot3(q, y)), pz = dot3(q, z); R.push(Math.hypot(...q)); dist = Math.max(dist, px * fy / asp + pz, py * fy + pz); }
  dist = dist * 1.04; const eye = c.map((v, i) => v + d[i] * dist), r = Math.max(...R) * 3.2, near = Math.max(dist - r, dist * 0.02), far = dist + r;
  const view = lookAt(eye, c, up), vp = m4(persp(fy, asp, near, far), view); let X0 = 1e9, X1 = -1e9, Y0 = 1e9, Y1 = -1e9;
  for (let k = 0; k < 8; k++) { const p = [k & 1 ? box.hi[0] : box.lo[0], k & 2 ? box.hi[1] : box.lo[1], k & 4 ? box.hi[2] : box.lo[2]], q = [0, 1, 3].map(i => vp[i] * p[0] + vp[4 + i] * p[1] + vp[8 + i] * p[2] + vp[12 + i]); X0 = Math.min(X0, q[0] / q[2]); X1 = Math.max(X1, q[0] / q[2]); Y0 = Math.min(Y0, q[1] / q[2]); Y1 = Math.max(Y1, q[1] / q[2]); }
  const raw = [X0, X1, Y0, Y1]; fit = fit || fitFor([raw], zoom); for (let k = 0; k < 4; k++) { vp[4 * k] = fit.s * vp[4 * k] + fit.x * vp[4 * k + 3]; vp[4 * k + 1] = fit.s * vp[4 * k + 1] + fit.y * vp[4 * k + 3]; }
  return { vp, inv: invert(vp), eye, dir: d, raw, project: (p) => { const q = [0, 1, 2, 3].map(i => vp[i] * p[0] + vp[4 + i] * p[1] + vp[8 + i] * p[2] + vp[12 + i]); return [(q[0] / q[3] * 0.5 + 0.5) * w, (0.5 - q[1] / q[3] * 0.5) * h, q[2] / q[3]]; } };
}

const UNSEEN = new Set(['zone', 'ghost', 'crack']);
function weave(m, f, u, v0) { const { pos, nrm, col } = m, n = pos.length / 3; for (let v = 0; v < n; v++) { const o = (v0 + v) * 7, p = 3 * v, q = 4 * (o + 6), c = 4 * v; f[o] = pos[p]; f[o + 1] = pos[p + 1]; f[o + 2] = pos[p + 2]; f[o + 3] = nrm[p]; f[o + 4] = nrm[p + 1]; f[o + 5] = nrm[p + 2]; u[q] = col[c]; u[q + 1] = col[c + 1]; u[q + 2] = col[c + 2]; u[q + 3] = col[c + 3]; } } // place, direction and colour side by side, 28 bytes a point
// Geometry of one side, ready to draw. surfaces: list of { mesh, kind: 'thing'|'floor'|'wall', out: [x, y, z] (which way a wall faces out) }
export class Stage {
  constructor(gpu, surfaces, dims, dx) {
    const d = this.device = gpu.device; this.dims = dims; this.dx = dx; this.ranges = []; this.slots = [];
    let nv = 0, ni = 0; for (const s of surfaces) { nv += s.mesh.pos.length / 3; for (const p of s.mesh.parts) if (!UNSEEN.has(p.role)) ni += p.count; }
    const vb = new ArrayBuffer(Math.max(1, nv) * 28), f = new Float32Array(vb), u = new Uint8Array(vb), ib = new Uint32Array(Math.max(3, ni)); let v0 = 0, i0 = 0;
    for (const s of surfaces) {
      const m = s.mesh, n = m.pos.length / 3; weave(m, f, u, v0); this.slots.push({ mesh: m, v0 });
      const solid = [], glass = []; for (const p of m.parts) { if (UNSEEN.has(p.role)) continue; for (let t = p.start; t < p.start + p.count; t += 3) ((m.col[4 * m.idx[t] + 3] & 7) === 1 ? glass : solid).push(m.idx[t], m.idx[t + 1], m.idx[t + 2]); }
      for (const [list, g] of [[solid, false], [glass, true]]) { if (!list.length) continue; for (let t = 0; t < list.length; t++) ib[i0 + t] = v0 + list[t]; this.ranges.push({ start: i0, count: list.length, glass: g, kind: s.kind, out: s.out || null }); i0 += list.length; }
      v0 += n;
    }
    this.vb = d.createBuffer({ size: vb.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(this.vb, 0, vb);
    this.ib = d.createBuffer({ size: ib.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST }); d.queue.writeBuffer(this.ib, 0, ib);
  }
  // Show a surface somewhere else: same points, new places. False if it is not the same shape.
  move(i, mesh) { const s = this.slots[i]; if (!s || s.mesh.pos.length !== mesh.pos.length || s.mesh.parts.length !== mesh.parts.length) return false; if (s.mesh === mesh) return true; const n = mesh.pos.length / 3, vb = new ArrayBuffer(n * 28); weave(mesh, new Float32Array(vb), new Uint8Array(vb), 0); this.device.queue.writeBuffer(this.vb, s.v0 * 28, vb); s.mesh = mesh; return true; }
  destroy() { this.vb.destroy(); this.ib.destroy(); }
}

export class Renderer {
  constructor(gpu) {
    const d = this.device = gpu.device; this.gpu = gpu; this.fmt = 'rgba8unorm';
    const mod = (code) => d.createShaderModule({ code }), U = GPUShaderStage;
    this.bgl0 = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: U.VERTEX | U.FRAGMENT, buffer: {} }, { binding: 1, visibility: U.VERTEX | U.FRAGMENT, sampler: {} }, { binding: 2, visibility: U.VERTEX | U.FRAGMENT, texture: { viewDimension: '3d' } }, { binding: 3, visibility: U.VERTEX | U.FRAGMENT, texture: {} }, { binding: 4, visibility: U.VERTEX | U.FRAGMENT, texture: { viewDimension: '3d' } }] });
    this.bglS = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: U.FRAGMENT, texture: { sampleType: 'depth' } }, { binding: 1, visibility: U.FRAGMENT, sampler: { type: 'comparison' } }] });
    this.bglD = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: U.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }] });
    this.bglT = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: U.VERTEX, buffer: { type: 'read-only-storage' } }, { binding: 1, visibility: U.VERTEX, buffer: { type: 'read-only-storage' } }, { binding: 2, visibility: U.VERTEX | U.FRAGMENT, buffer: {} }] });
    const pl = (...b) => d.createPipelineLayout({ bindGroupLayouts: b });
    const vtx = [{ arrayStride: 28, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }, { shaderLocation: 2, offset: 24, format: 'unorm8x4' }] }];
    const over = { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one' } };
    const ds = (w, c) => ({ format: 'depth24plus', depthWriteEnabled: w, depthCompare: c }), ms = { count: 4 }, M = mod(MESH), S = mod(SLICE), K = mod(STREAK), KI = mod(STREAK_IN), B = mod(BACK), VO = mod(VOLUME);
    const rp = (o) => d.createRenderPipeline(o);
    this.pMesh = rp({ layout: pl(this.bgl0, this.bglS), vertex: { module: M, entryPoint: 'vs', buffers: vtx }, fragment: { module: M, entryPoint: 'fs', targets: [{ format: this.fmt }] }, primitive: {}, depthStencil: ds(true, 'less'), multisample: ms });
    this.pFloor = rp({ layout: pl(this.bgl0, this.bglS), vertex: { module: M, entryPoint: 'vs', buffers: vtx }, fragment: { module: M, entryPoint: 'fsFloor', targets: [{ format: this.fmt }] }, primitive: {}, depthStencil: ds(true, 'less'), multisample: ms });
    this.pGlass = rp({ layout: pl(this.bgl0, this.bglS), vertex: { module: M, entryPoint: 'vs', buffers: vtx }, fragment: { module: M, entryPoint: 'fsGlass', targets: [{ format: this.fmt, blend: over }] }, primitive: {}, depthStencil: ds(false, 'less'), multisample: ms });
    this.pBack = rp({ layout: pl(this.bgl0), vertex: { module: B, entryPoint: 'vs' }, fragment: { module: B, entryPoint: 'fs', targets: [{ format: this.fmt }] }, primitive: {}, depthStencil: ds(false, 'always'), multisample: ms });
    this.pSlice = rp({ layout: pl(this.bgl0), vertex: { module: S, entryPoint: 'vs', buffers: [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] }, fragment: { module: S, entryPoint: 'fs', targets: [{ format: this.fmt, blend: over }] }, primitive: {}, depthStencil: ds(true, 'less'), multisample: ms });
    this.pStreak = rp({ layout: pl(this.bgl0, this.bglT), vertex: { module: K, entryPoint: 'vs' }, fragment: { module: K, entryPoint: 'fs', targets: [{ format: this.fmt, blend: over }] }, primitive: {}, depthStencil: ds(false, 'less-equal'), multisample: ms });
    this.pStreakIn = rp({ layout: pl(this.bgl0, this.bglT, this.bglD), vertex: { module: KI, entryPoint: 'vs' }, fragment: { module: KI, entryPoint: 'fsIn', targets: [{ format: this.fmt, blend: over }] }, primitive: {} });
    this.pVol = rp({ layout: pl(this.bgl0, this.bglD), vertex: { module: VO, entryPoint: 'vs' }, fragment: { module: VO, entryPoint: 'fs', targets: [{ format: this.fmt, blend: over }] }, primitive: {} });
    this.pShadow = rp({ layout: pl(this.bgl0), vertex: { module: mod(SHADOWS), entryPoint: 'vs', buffers: [{ arrayStride: 28, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] }, primitive: { cullMode: 'none' }, depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2 } });
    this.cPack = d.createComputePipeline({ layout: 'auto', compute: { module: mod(PACK), entryPoint: 'main' } }); this.cPack2 = d.createComputePipeline({ layout: 'auto', compute: { module: mod(PACK2), entryPoint: 'main' } }); this.cMove = d.createComputePipeline({ layout: 'auto', compute: { module: mod(MOVE), entryPoint: 'main' } });
    this.lin = d.createSampler({ magFilter: 'linear', minFilter: 'linear' }); this.cmp = d.createSampler({ compare: 'less', magFilter: 'linear', minFilter: 'linear' });
    this.blank3 = d.createTexture({ size: [1, 1, 1], dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING }); this.shadowTex = d.createTexture({ size: [SHADOW, SHADOW], format: 'depth24plus', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.sBG = d.createBindGroup({ layout: this.bglS, entries: [{ binding: 0, resource: this.shadowTex.createView() }, { binding: 1, resource: this.cmp }] });
    this.luts = new Map(); this.targets = new Map(); this.frame = 0;
  }
  lut(name) { let t = this.luts.get(name); if (!t) { t = this.device.createTexture({ size: [256, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }); this.device.queue.writeTexture({ texture: t }, scaleLUT(name), { bytesPerRow: 1024 }, [256, 1]); this.luts.set(name, t); } return t; }
  target(w, h) { const k = w + 'x' + h; let t = this.targets.get(k); if (!t) { const d = this.device, R = GPUTextureUsage.RENDER_ATTACHMENT; const row = Math.ceil(w * 4 / 256) * 256; t = { w, h, row, ms: d.createTexture({ size: [w, h], sampleCount: 4, format: this.fmt, usage: R }), out: d.createTexture({ size: [w, h], format: this.fmt, usage: R | GPUTextureUsage.COPY_SRC }), z: d.createTexture({ size: [w, h], sampleCount: 4, format: 'depth24plus', usage: R | GPUTextureUsage.TEXTURE_BINDING }), pool: [] }; t.zBG = d.createBindGroup({ layout: this.bglD, entries: [{ binding: 0, resource: t.z.createView() }] }); this.targets.set(k, t); if (this.targets.size > 8) { const [old, q] = this.targets.entries().next().value; this.targets.delete(old); for (const b of [q.ms, q.out, q.z, ...q.pool]) b.destroy(); } } else { this.targets.delete(k); this.targets.set(k, t); } return t; } // the last few sizes are kept

  // Per-side drawing state: field textures, streaks. opts: { streaks, axis (-1 or 0..2), plane, box }
  attach(stage, flow, opts = {}) {
    const d = this.device, g = flow?.grid, B = GPUBufferUsage, a = { stage, flow, opts, head: 0, seed: 1 };
    a.ub = d.createBuffer({ size: 384, usage: B.UNIFORM | B.COPY_DST });
    const tex = (grid) => d.createTexture({ size: [grid.nx, grid.ny, grid.nz], dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING });
    a.field = g ? tex(g) : null; a.extra = g && opts.pressure ? tex(g) : null;
    if (g) {
      a.pk = d.createBuffer({ size: 48, usage: B.UNIFORM | B.COPY_DST });
      a.packBG = [0, 1].map(s => d.createBindGroup({ layout: this.cPack.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: a.pk } }, { binding: 1, resource: { buffer: flow.vel } }, { binding: 2, resource: { buffer: flow.s[s] } }, { binding: 3, resource: { buffer: flow.cells } }, { binding: 4, resource: a.field.createView() }] }));
      if (a.extra) { a.avg = d.createBuffer({ size: flow.n * 8, usage: B.STORAGE }); a.pack2BG = d.createBindGroup({ layout: this.cPack2.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: a.pk } }, { binding: 1, resource: { buffer: flow.vel } }, { binding: 2, resource: { buffer: flow.prs } }, { binding: 3, resource: { buffer: flow.cells } }, { binding: 4, resource: { buffer: a.avg } }, { binding: 5, resource: a.extra.createView() }] }); }
      const n = a.n = opts.streaks || 0;
      if (n) { a.trail = d.createBuffer({ size: n * TRAIL * 16, usage: B.STORAGE }); a.age = d.createBuffer({ size: n * 8, usage: B.STORAGE | B.COPY_DST }); a.mb = d.createBuffer({ size: 80, usage: B.UNIFORM | B.COPY_DST }); a.sb = d.createBuffer({ size: 32, usage: B.UNIFORM | B.COPY_DST });
        a.moveBG = d.createBindGroup({ layout: this.cMove.getBindGroupLayout(0), entries: [a.mb, flow.vel, flow.cells, a.trail, a.age].map((b, k) => ({ binding: k, resource: { buffer: b } })) }); a.streakBG = d.createBindGroup({ layout: this.bglT, entries: [a.trail, a.age, a.sb].map((b, k) => ({ binding: k, resource: { buffer: b } })) }); }
    }
    a.sliceVB = d.createBuffer({ size: 72, usage: B.VERTEX | B.COPY_DST });
    a.bg = (lut) => d.createBindGroup({ layout: this.bgl0, entries: [{ binding: 0, resource: { buffer: a.ub } }, { binding: 1, resource: this.lin }, { binding: 2, resource: (a.field || this.blank3).createView() }, { binding: 3, resource: this.lut(lut).createView() }, { binding: 4, resource: (a.extra || this.blank3).createView() }] });
    a.destroy = () => { for (const b of [a.ub, a.pk, a.avg, a.trail, a.age, a.mb, a.sb, a.sliceVB, a.field, a.extra]) b?.destroy(); };
    return a;
  }
  // Move the streaks on by dt seconds of simulated air (call after the solver stepped).
  moveStreaks(a, dt) {
    if (!a.n) return; const d = this.device, f = a.flow, g = f.grid, o = a.opts; a.head = (a.head + 1) % TRAIL; a.seed += 104729;
    const b = new ArrayBuffer(80), u = new Uint32Array(b), v = new Float32Array(b); u[0] = g.nx; u[1] = g.ny; u[2] = g.nz; u[3] = a.n; v[4] = g.dx; v[5] = f.velScale; v[6] = dt; v[7] = a.head; v[8] = o.axis ?? -1; v[9] = o.plane ?? 0; v[10] = a.seed % 16777213; v[11] = o.life || 70; v.set(o.box.lo, 12); v.set(o.box.hi, 16); d.queue.writeBuffer(a.mb, 0, b);
    const enc = d.createCommandEncoder(), p = enc.beginComputePass(); p.setPipeline(this.cMove); p.setBindGroup(0, a.moveBG); p.dispatchWorkgroups(Math.ceil(a.n / 64)); p.end(); d.queue.submit([enc.finish()]);
  }
  // look: { w, h, cam, field: 'heat'|'smoke'|'speed'|'pressure', min, max, scale, slice: { axis, at, opacity } | null, volume: density, streak: px, streakSpeed, cut: { n, w } | null, bg, ambient, floor, gridStep }
  async draw(a, look) {
    const d = this.device, { w, h, cam } = look, t = this.target(w, h), st = a.stage, dim = st.dims;
    const F = ['heat', 'smoke', 'speed', 'pressure'].indexOf(look.field), L = norm(look.light || [0.45, 1, 0.6]);
    const c = dim.map(v => v / 2), r = Math.hypot(...dim) * 0.62, le = c.map((v, i) => v + L[i] * r * 2), lvp = m4(ortho(2 * r, 2 * r, r * 0.5, r * 3.5), lookAt(le, c, Math.abs(L[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0]));
    const ub = new Float32Array(96); ub.set(cam.vp, 0); ub.set(cam.inv, 16); ub.set(lvp, 32); ub.set([...cam.eye, 1], 48); ub.set([...L, look.sun ?? 1.25], 52); ub.set(look.cut ? [...look.cut.n, look.cut.w] : [0, 0, 0, 0], 56); ub.set([...dim, st.dx], 60); ub.set([F, look.min, look.max, look.slice?.opacity ?? 1], 64); ub.set([look.volume || 0, look.streak || 2, this.frame++, look.cut ? 1 : 0], 68); ub.set([w, h, look.ambient ?? 0.55, a.flow ? 1 : 0], 72);
    const bg = (look.bg || [16, 19, 27]).map(toLin); ub.set([...bg, 1], 76); ub.set([look.still || 0, look.fade || 0, look.stillOut ?? look.still ?? 0, 0], 80); ub.set([look.slice?.axis ?? 0, look.slice?.at ?? 0, look.gridStep || 1, look.floor || 0], 84); ub.set([...(look.inside?.lo || [0, 0, 0]), 0, ...(look.inside?.hi || dim), 0], 88); d.queue.writeBuffer(a.ub, 0, ub);
    const enc = d.createCommandEncoder();
    if (a.flow) {
      const f = a.flow, g = f.grid, b = new ArrayBuffer(48), u = new Uint32Array(b), v = new Float32Array(b); u[0] = g.nx; u[1] = g.ny; u[2] = g.nz; u[3] = 0; v[4] = f.velScale; v[5] = f.T0; v[6] = 1.2 * f.velScale * f.velScale / 3; v[7] = look.pressureMix ?? 0.15; v[8] = look.uRef || 1; d.queue.writeBuffer(a.pk, 0, b);
      const p = enc.beginComputePass(); p.setPipeline(this.cPack); p.setBindGroup(0, a.packBG[f.sa]); p.dispatchWorkgroups(Math.ceil(g.nx / 4), Math.ceil(g.ny / 4), Math.ceil(g.nz / 4)); if (a.extra) { p.setPipeline(this.cPack2); p.setBindGroup(0, a.pack2BG); p.dispatchWorkgroups(Math.ceil(g.nx / 4), Math.ceil(g.ny / 4), Math.ceil(g.nz / 4)); } p.end();
    }
    const bg0 = a.bg(look.scale || 'heat');
    { const p = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: this.shadowTex.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } }); p.setPipeline(this.pShadow); p.setBindGroup(0, bg0); p.setVertexBuffer(0, st.vb); p.setIndexBuffer(st.ib, 'uint32'); for (const q of st.ranges) if (q.kind === 'thing' && !q.glass) p.drawIndexed(q.count, 1, q.start); p.end(); }
    const p = enc.beginRenderPass({ colorAttachments: [{ view: t.ms.createView(), resolveTarget: t.out.createView(), loadOp: 'clear', clearValue: [0, 0, 0, 1], storeOp: 'discard' }], depthStencilAttachment: { view: t.z.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
    p.setBindGroup(0, bg0); p.setPipeline(this.pBack); p.draw(3); p.setBindGroup(1, this.sBG); p.setVertexBuffer(0, st.vb); p.setIndexBuffer(st.ib, 'uint32');
    const shown = (q) => !q.out || dot3(q.out, cam.dir) < (look.openBelow ?? 0.08); // walls between us and the room are left out
    for (const q of st.ranges) { if (q.glass || !shown(q)) continue; p.setPipeline(q.kind === 'floor' ? this.pFloor : this.pMesh); p.drawIndexed(q.count, 1, q.start); }
    if (look.slice && a.flow) { const s = look.slice, B = s.box || { lo: [0, 0, 0], hi: dim }, ax = s.axis, u = (ax + 1) % 3, v = (ax + 2) % 3, P = (i, j) => { const q = [0, 0, 0]; q[ax] = s.at; q[u] = i ? B.hi[u] : B.lo[u]; q[v] = j ? B.hi[v] : B.lo[v]; return q; }; d.queue.writeBuffer(a.sliceVB, 0, new Float32Array([...P(0, 0), ...P(1, 0), ...P(1, 1), ...P(0, 0), ...P(1, 1), ...P(0, 1)])); p.setPipeline(this.pSlice); p.setVertexBuffer(0, a.sliceVB); p.draw(6); p.setVertexBuffer(0, st.vb); }
    for (const q of st.ranges) { if (!q.glass || !shown(q)) continue; p.setPipeline(this.pGlass); p.drawIndexed(q.count, 1, q.start); }
    const inside = !!(look.volume && a.flow); if (a.n && look.streak) d.queue.writeBuffer(a.sb, 0, new Float32Array([a.head, look.streakSpeed || 1, look.streakAlpha ?? 0.9, look.streakTint || 0, look.streakDepth || 0, look.streakSolid ?? 1, 0, 0]));
    if (a.n && look.streak && !inside) { p.setPipeline(this.pStreak); p.setBindGroup(1, a.streakBG); p.draw(6, a.n * (TRAIL - 1)); }
    p.end();
    if (inside) { const q = enc.beginRenderPass({ colorAttachments: [{ view: t.out.createView(), loadOp: 'load', storeOp: 'store' }] }); q.setPipeline(this.pVol); q.setBindGroup(0, bg0); q.setBindGroup(1, t.zBG); q.draw(3); if (a.n && look.streak) { q.setPipeline(this.pStreakIn); q.setBindGroup(1, a.streakBG); q.setBindGroup(2, t.zBG); q.draw(6, a.n * (TRAIL - 1)); } q.end(); }
    const rb = t.pool.pop() || d.createBuffer({ size: t.row * h, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }); enc.copyTextureToBuffer({ texture: t.out }, { buffer: rb, bytesPerRow: t.row }, [w, h]); d.queue.submit([enc.finish()]);
    await rb.mapAsync(GPUMapMode.READ); const src = new Uint8Array(rb.getMappedRange()), out = new Uint8ClampedArray(w * h * 4); for (let y = 0; y < h; y++) out.set(src.subarray(y * t.row, y * t.row + w * 4), y * w * 4); for (let i = 3; i < out.length; i += 4) out[i] = 255; rb.unmap(); t.pool.push(rb); return out;
  }
}
