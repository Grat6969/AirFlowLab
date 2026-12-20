// The prop room: real-size 3D things to put in a clip.
//
// Every thing stands at its own origin (centre of its footprint, floor level) and
// faces +z; lengths in metres. make(b, o) builds the shape. air(o) says what it does
// to the air: zones that push, heat, cool or smoke, warm surfaces, leafiness.
// fan: an open fan (thrust = air density x area x speed squared). vent 'out'/'in': a
// grille on a casing that blows or draws exactly that much air; watts warm or cool it
// on the way through. area is the real opening in square metres at size 1.
// `heat` gives the default warmth: watts (with the share that goes out as radiation
// and so never reaches the air) or a surface temperature in °C.

import { Builder, clay, bounds, rot, mul, move, scaleM } from './mesh.js';

const DK = '#23262c', MID = '#5b6270', LT = '#c9ced6', WHITE = '#eef0f2', WOOD = '#8a5a34', WOOD2 = '#b5804d', RED = '#c8372d', BLUE = '#2f5fa8', GREEN = '#3f8f4f', YEL = '#e9b631', ORG = '#e57b2b', SKIN = '#d9a27e', CHROME = '#b9c0c9';
const side = (b, x, fn) => b.with(mul(move(x, 0, 0), rot('y', -90)), fn); // draw in (z, y), extrude across x
const wheel = (b, x, y, z, r, w) => b.with(mul(move(x, y, z), rot('z', 90)), (q) => { q.color(DK).lathe(0, -w / 2, 0, [[r * 0.6, 0], [r * 0.93, 0], [r, w * 0.15], [r, w * 0.85], [r * 0.93, w], [r * 0.6, w]], 26); q.color(CHROME, 'metal').cyl(0, -w * 0.46, 0, r * 0.6, w * 0.92, 20); });
const wheels = (b, xs, zs, r, w) => { for (const x of xs) for (const z of zs) wheel(b, x, r, z, r, w); };
const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
const cache = new Map();
const once = (key, fn) => { if (!cache.has(key)) cache.set(key, fn()); return cache.get(key); };

// ---------- people ----------
const SHIRTS = ['#3b82c4', '#c2553b', '#4b9b6a', '#8a64b8', '#d19a2e', '#3f4a5c'];
function personClay(pose, shirt, pants, SKIN, DK) {
  const S = shirt, P = pants, p = [];
  const limb = (a, b, r, r2, c, k = 0.035) => p.push({ a, b, r, r2, c, k });
  if (pose === 'stand' || pose === 'arms') {
    p.push({ a: [0, 1.64, 0.01], r: 1, s: [0.078, 0.112, 0.095], c: SKIN, k: 0.02 }); limb([0, 1.44, 0], [0, 1.55, 0], 0.055, 0.05, SKIN, 0.03);
    limb([0, 0.98, 0], [0, 1.28, 0], 0.135, 0.15, S, 0.08); limb([-0.12, 1.37, 0], [0.12, 1.37, 0], 0.075, 0.075, S, 0.06);
    for (const s of [-1, 1]) { if (pose === 'arms') { limb([0.18 * s, 1.37, 0], [0.45 * s, 1.36, 0], 0.052, 0.042, S); limb([0.45 * s, 1.36, 0], [0.7 * s, 1.36, 0.02], 0.038, 0.032, SKIN); p.push({ a: [0.77 * s, 1.36, 0.02], r: 0.045, c: SKIN, k: 0.02 }); } else { limb([0.19 * s, 1.36, 0], [0.24 * s, 1.08, 0], 0.052, 0.043, S); limb([0.24 * s, 1.08, 0], [0.25 * s, 0.84, 0.05], 0.038, 0.032, SKIN); p.push({ a: [0.25 * s, 0.78, 0.06], r: 0.045, c: SKIN, k: 0.02 }); }
      limb([0.085 * s, 0.9, 0], [0.1 * s, 0.5, 0.01], 0.088, 0.062, P, 0.05); limb([0.1 * s, 0.5, 0.01], [0.105 * s, 0.1, -0.01], 0.058, 0.044, P); limb([0.105 * s, 0.045, -0.04], [0.115 * s, 0.045, 0.14], 0.045, 0.04, DK, 0.02); }
  } else if (pose === 'sit') { // seat top at 0.46
    p.push({ a: [0, 1.24, 0.02], r: 1, s: [0.078, 0.112, 0.095], c: SKIN, k: 0.02 }); limb([0, 1.04, 0], [0, 1.15, 0.01], 0.055, 0.05, SKIN, 0.03);
    limb([0, 0.6, 0], [0, 0.88, 0], 0.145, 0.15, S, 0.08); limb([-0.12, 0.97, 0], [0.12, 0.97, 0], 0.075, 0.075, S, 0.06);
    for (const s of [-1, 1]) { limb([0.19 * s, 0.96, 0], [0.23 * s, 0.7, 0.05], 0.052, 0.043, S); limb([0.23 * s, 0.7, 0.05], [0.17 * s, 0.64, 0.3], 0.038, 0.032, SKIN); p.push({ a: [0.16 * s, 0.64, 0.35], r: 0.045, c: SKIN, k: 0.02 });
      limb([0.09 * s, 0.55, 0.02], [0.1 * s, 0.55, 0.44], 0.088, 0.066, P, 0.05); limb([0.1 * s, 0.54, 0.45], [0.1 * s, 0.1, 0.47], 0.058, 0.045, P); limb([0.1 * s, 0.045, 0.44], [0.11 * s, 0.045, 0.62], 0.045, 0.04, DK, 0.02); }
  } else { // lying on the back, head toward +z, top of the support at y = 0
    p.push({ a: [0, 0.11, 0.74], r: 1, s: [0.078, 0.095, 0.112], c: SKIN, k: 0.02 }); limb([0, 0.1, 0.55], [0, 0.1, 0.64], 0.055, 0.05, SKIN, 0.03);
    limb([0, 0.13, 0.08], [0, 0.13, 0.38], 0.13, 0.135, S, 0.08); limb([-0.12, 0.12, 0.47], [0.12, 0.12, 0.47], 0.075, 0.075, S, 0.06);
    for (const s of [-1, 1]) { limb([0.19 * s, 0.1, 0.46], [0.27 * s, 0.07, 0.18], 0.05, 0.042, S); limb([0.27 * s, 0.07, 0.18], [0.26 * s, 0.06, -0.06], 0.038, 0.032, SKIN); limb([0.09 * s, 0.11, 0], [0.11 * s, 0.1, -0.4], 0.088, 0.062, P, 0.05); limb([0.11 * s, 0.09, -0.4], [0.12 * s, 0.06, -0.8], 0.056, 0.044, P); limb([0.12 * s, 0.06, -0.86], [0.13 * s, 0.17, -0.88], 0.045, 0.04, SKIN, 0.02); }
  }
  return clay(p, { k: 0.04, res: 84 });
}
// the head of a person (its middle, up is up, +z is where the face looks), for what is worn on it
const HEADS = { stand: move(0, 1.64, 0.01), arms: move(0, 1.64, 0.01), sit: move(0, 1.24, 0.02), lie: mul(move(0, 0.11, 0.74), mul(rot('z', 180), rot('x', 90))) };
const hair = { // shapes around a head of 0.16 x 0.22 x 0.19 m
  short: (b) => b.ball(0, 0.024, -0.014, 0.087, 0.112, 0.099, 26), long: (b) => b.ball(0, 0.024, -0.014, 0.088, 0.112, 0.1, 26).ball(0, -0.07, -0.062, 0.088, 0.17, 0.05, 22), bun: (b) => b.ball(0, 0.02, -0.014, 0.085, 0.108, 0.098, 26).ball(0, 0.135, -0.05, 0.045, 0.042, 0.045, 18), curly: (b) => { for (let i = 0; i < 34; i++) { const t = 0.12 + 0.88 * (i / 33), a = i * 2.4, y = 0.115 - 0.16 * t, r = 0.088 * Math.sqrt(Math.max(0, 1 - ((y - 0.005) / 0.125) ** 2)); if (Math.sin(a) > 0.35 && y < 0.055) continue; b.ball(r * Math.cos(a), y + 0.012, 1.1 * r * Math.sin(a) - 0.008, 0.034, 0.034, 0.034, 10); } },
};
const hats = { // c: the color picked, or the hat's own
  cap: (b, c) => b.color(c || '#2f5fa8').lathe(0, 0.035, 0, [[0.094, 0], [0.093, 0.035], [0.066, 0.085], [0, 0.1]], 28).with(mul(move(0, 0.037, 0.12), rot('x', 8)), (q) => q.with(scaleM(1, 1, 0.95), (w) => w.cyl(0, 0, 0, 0.075, 0.008, 24))), cowboy: (b, c) => b.color(c || '#8a5a34').with(scaleM(0.9, 1, 1.1), (q) => q.lathe(0, 0.045, 0, [[0, 0], [0.16, 0.012], [0.205, 0.045], [0.2, 0.052], [0.1, 0.024], [0.092, 0.1], [0.075, 0.125], [0, 0.112]], 34)).color('#2b1c12').with(scaleM(0.9, 1, 1.1), (q) => q.lathe(0, 0.068, 0, [[0.103, 0], [0.1015, 0.018]], 30, 0)),
  party: (b, c) => { b.color(c || '#e0567f').cone(0, 0.07, 0, 0.068, 0.004, 0.17, 24); for (let i = 0; i < 9; i++) { const a = i * 2.4, t = 0.1 + 0.08 * i, r = 0.068 * (1 - t) + 0.003; b.color([YEL, WHITE, '#59b7e8'][i % 3]).ball(r * Math.cos(a), 0.07 + 0.17 * t, r * Math.sin(a), 0.009, 0.009, 0.009, 8); } b.color(YEL).ball(0, 0.245, 0, 0.02, 0.02, 0.02, 14); }, beanie: (b, c) => b.color(c || '#c2553b').lathe(0, 0.018, 0, [[0.096, 0], [0.097, 0.04], [0.09, 0.07], [0.056, 0.108], [0, 0.118]], 28).lathe(0, 0.012, 0, [[0.102, 0], [0.104, 0.034], [0.098, 0.038]], 28).color(WHITE).ball(0, 0.15, 0, 0.026, 0.026, 0.026, 14),
  top: (b, c) => b.color(c || '#17181c', 'metal').cyl(0, 0.055, 0, 0.145, 0.008, 34).cyl(0, 0.06, 0, 0.088, 0.17, 30).color(RED).lathe(0, 0.066, 0, [[0.0895, 0], [0.0895, 0.028]], 30, 0), chef: (b, c) => { b.color(c || WHITE).cyl(0, 0.045, 0, 0.092, 0.075, 28); for (let i = 0; i < 7; i++) { const a = 6.2832 * i / 7; b.ball(0.06 * Math.cos(a), 0.155, 0.06 * Math.sin(a), 0.055, 0.05, 0.055, 16); } b.ball(0, 0.18, 0, 0.07, 0.05, 0.07, 18); },
  hard: (b, c) => b.color(c || '#f2c230', 'metal').lathe(0, 0.03, 0, [[0.108, 0], [0.106, 0.03], [0.09, 0.075], [0.05, 0.11], [0, 0.118]], 30).with(scaleM(1, 1, 1.12), (q) => q.cyl(0, 0.03, 0.004, 0.118, 0.008, 30)).rbox(0, 0.075, 0, 0.026, 0.078, 0.17, 0.012), santa: (b, c) => b.color(c || RED).rod([0, 0.04, 0], [0.02, 0.15, -0.03], 0.09, 0.05).rod([0.02, 0.15, -0.03], [0.095, 0.185, -0.075], 0.05, 0.018).color(WHITE).torus(0, 0.045, 0, 0.088, 0.02, 30, 10).ball(0.11, 0.175, -0.08, 0.028, 0.028, 0.028, 14),
};
// hair and hats are only drawn: the air goes round the same head with or without them
const person = (b, o) => b.with(o.pose === 'lie' ? rot('y', 180) : move(0, 0, 0), (q) => { const shirt = o.top || SHIRTS[o.shirt % 6] || SHIRTS[0], pants = o.pants || '#39404f', skin = o.skin || SKIN; q.mesh(once(`person|${o.pose}|${shirt}|${pants}|${skin}`, () => personClay(o.pose, shirt, pants, skin, DK))); // lying: head toward the back
  if (hair[o.hair] || hats[o.hat]) q.as('look', (w) => w.with(HEADS[o.pose] || HEADS.stand, (k) => { if (hair[o.hair]) { k.color(o.hairColor || '#3b2a1f'); hair[o.hair](k); } if (hats[o.hat]) hats[o.hat](k, o.hatColor); })); });

// ---------- animals ----------
const beasts = {
  cow: () => clay([
    { a: [0, 1.02, -0.62], b: [0, 1.06, 0.5], r: 0.39, r2: 0.37, c: '#f1efe9', k: 0.2 }, { a: [0, 1.0, 0], r: 0.43, c: '#f1efe9', k: 0.2 }, { a: [0, 1.22, 0.62], b: [0, 1.42, 0.98], r: 0.21, r2: 0.16, c: '#f1efe9', k: 0.12 }, { a: [0, 1.44, 1.05], b: [0, 1.26, 1.34], r: 0.135, r2: 0.085, c: '#2a2523', k: 0.06 }, { a: [0, 1.24, 1.37], r: 0.095, c: '#dca69c', k: 0.04 },
    ...[-1, 1].flatMap(s => [{ a: [0.14 * s, 1.52, 1.0], b: [0.3 * s, 1.5, 0.97], r: 0.045, r2: 0.03, c: '#2a2523', k: 0.03 }, { a: [0.08 * s, 1.56, 1.0], b: [0.17 * s, 1.7, 1.02], r: 0.028, r2: 0.012, c: '#d9cfae', k: 0.02 }, { a: [0.2 * s, 0.85, 0.5], b: [0.2 * s, 0.1, 0.52], r: 0.115, r2: 0.06, c: '#f1efe9', k: 0.1 }, { a: [0.2 * s, 0.08, 0.53], b: [0.2 * s, 0.05, 0.56], r: 0.07, c: '#2a2523', k: 0.02 }, { a: [0.2 * s, 0.9, -0.66], b: [0.2 * s, 0.1, -0.7], r: 0.15, r2: 0.06, c: '#f1efe9', k: 0.1 }, { a: [0.2 * s, 0.08, -0.69], b: [0.2 * s, 0.05, -0.66], r: 0.07, c: '#2a2523', k: 0.02 }]),
    { a: [0, 0.66, -0.4], r: 0.17, c: '#dca69c', k: 0.06 }, { a: [0, 1.3, -1.0], b: [0, 0.6, -1.1], r: 0.03, r2: 0.025, c: '#f1efe9', k: 0.03 }, { a: [0, 0.52, -1.1], r: 0.06, c: '#2a2523', k: 0.03 },
  ], { res: 96, paint: (x, y, z) => { const n = Math.sin(3.1 * z + 2 * y + 0.7) + Math.sin(4.7 * x + 2.3 * z - 1.2) + Math.sin(3.3 * y - 2.9 * z + 4 * Math.abs(x)); return y > 0.62 && z < 0.8 && n > 0.25 ? '#2a2523' : null; } }),
  trex: () => { const G = '#5f7a43', L = '#b9b27a'; return clay([
    { a: [0, 2.35, -0.6], b: [0, 2.75, 0.9], r: 0.62, r2: 0.5, c: G, k: 0.4 }, { a: [0, 2.2, -0.2], r: 0.66, c: G, k: 0.4 }, { a: [0, 2.9, 1.1], b: [0, 3.55, 1.75], r: 0.42, r2: 0.32, c: G, k: 0.3 }, { a: [0, 3.72, 1.9], b: [0, 3.62, 2.75], r: 0.38, r2: 0.22, c: G, k: 0.15 }, { a: [0, 3.38, 1.95], b: [0, 3.26, 2.6], r: 0.2, r2: 0.13, c: L, k: 0.06 },
    { a: [0, 2.3, -0.8], b: [0, 2.15, -2.4], r: 0.52, r2: 0.26, c: G, k: 0.3 }, { a: [0, 2.15, -2.4], b: [0, 2.35, -4.3], r: 0.26, r2: 0.05, c: G, k: 0.1 },
    ...[-1, 1].flatMap(s => [{ a: [0.42 * s, 2.1, -0.35], b: [0.5 * s, 1.35, 0.25], r: 0.42, r2: 0.27, c: G, k: 0.2 }, { a: [0.5 * s, 1.3, 0.25], b: [0.5 * s, 0.55, -0.35], r: 0.24, r2: 0.14, c: G, k: 0.1 }, { a: [0.5 * s, 0.55, -0.35], b: [0.5 * s, 0.14, 0.0], r: 0.14, r2: 0.13, c: G, k: 0.08 }, { a: [0.5 * s, 0.12, 0], b: [0.5 * s, 0.09, 0.62], r: 0.13, r2: 0.08, c: G, k: 0.08 }, { a: [0.5 * s, 0.1, 0.1], b: [0.72 * s, 0.08, 0.5], r: 0.08, r2: 0.06, c: G, k: 0.05 }, { a: [0.36 * s, 2.5, 1.15], b: [0.42 * s, 2.2, 1.5], r: 0.11, r2: 0.07, c: G, k: 0.06 }, { a: [0.42 * s, 2.2, 1.5], b: [0.4 * s, 2.3, 1.75], r: 0.06, r2: 0.045, c: G, k: 0.04 }, { a: [0.27 * s, 3.9, 2.08], r: 0.075, c: '#1b1a17', k: 0.02 }]),
  ], { res: 110, paint: (x, y, z, n) => (n[1] < -0.35 && z > -2.5 && y > 1.2 && Math.abs(x) < 0.45 ? L : Math.sin(5 * z) > 0.75 && n[1] > 0.25 ? '#4a6234' : null) }); },
  dog: () => { const G = '#5a616c', W = '#eceae6'; return clay([
    { a: [0, 0.46, -0.28], b: [0, 0.5, 0.2], r: 0.135, r2: 0.155, c: G, k: 0.08 }, { a: [0, 0.56, 0.26], b: [0, 0.7, 0.38], r: 0.11, r2: 0.09, c: G, k: 0.06 }, { a: [0, 0.76, 0.42], r: 0.1, c: G, k: 0.04 }, { a: [0, 0.73, 0.5], b: [0, 0.71, 0.6], r: 0.055, r2: 0.035, c: W, k: 0.03 }, { a: [0, 0.725, 0.64], r: 0.02, c: '#16161a', k: 0.008 },
    ...[-1, 1].flatMap(s => [{ a: [0.06 * s, 0.84, 0.4], b: [0.075 * s, 0.93, 0.39], r: 0.035, r2: 0.012, c: G, k: 0.02 }, { a: [0.08 * s, 0.42, 0.2], b: [0.08 * s, 0.05, 0.22], r: 0.055, r2: 0.032, c: W, k: 0.04 }, { a: [0.08 * s, 0.04, 0.22], b: [0.08 * s, 0.035, 0.27], r: 0.036, c: W, k: 0.02 }, { a: [0.085 * s, 0.4, -0.3], b: [0.085 * s, 0.22, -0.36], r: 0.075, r2: 0.04, c: G, k: 0.04 }, { a: [0.085 * s, 0.22, -0.36], b: [0.085 * s, 0.05, -0.32], r: 0.038, r2: 0.03, c: W, k: 0.03 }, { a: [0.085 * s, 0.04, -0.32], b: [0.085 * s, 0.035, -0.27], r: 0.035, c: W, k: 0.02 }]),
    { a: [0, 0.55, -0.4], b: [0, 0.74, -0.5], r: 0.05, r2: 0.06, c: G, k: 0.04 }, { a: [0, 0.74, -0.5], b: [0, 0.8, -0.36], r: 0.06, r2: 0.035, c: W, k: 0.03 },
  ], { res: 92, paint: (x, y, z, n) => (n[1] < -0.3 && y < 0.52 ? W : null) }); },
  duck: () => { const Y = '#f2c428'; return clay([
    { a: [0, 0.42, 0], r: 0.5, s: [0.78, 0.66, 1], c: Y, k: 0.15 }, { a: [0, 0.6, -0.36], b: [0, 0.82, -0.56], r: 0.2, r2: 0.06, c: Y, k: 0.12 }, { a: [0, 0.86, 0.22], r: 0.27, c: Y, k: 0.12 }, { a: [0, 0.82, 0.47], b: [0, 0.8, 0.6], r: 0.09, r2: 0.05, c: '#e8762a', k: 0.03 },
    ...[-1, 1].flatMap(s => [{ a: [0.34 * s, 0.46, -0.05], b: [0.36 * s, 0.5, -0.28], r: 0.14, r2: 0.06, c: Y, k: 0.06 }, { a: [0.12 * s, 0.95, 0.43], r: 0.035, c: '#15151a', k: 0.008 }]),
  ], { res: 84 }); },
  elephant: () => { const G = '#8b8f97'; return clay([
    { a: [0, 1.95, -0.8], b: [0, 2.05, 0.7], r: 0.86, r2: 0.82, c: G, k: 0.4 }, { a: [0, 2.35, 1.4], b: [0, 2.5, 1.75], r: 0.55, r2: 0.5, c: G, k: 0.25 }, { a: [0, 2.2, 2.2], b: [0, 1.2, 2.55], r: 0.23, r2: 0.15, c: G, k: 0.15 }, { a: [0, 1.2, 2.55], b: [0, 0.45, 2.5], r: 0.15, r2: 0.1, c: G, k: 0.08 }, { a: [0, 0.45, 2.5], b: [0, 0.35, 2.75], r: 0.1, r2: 0.08, c: G, k: 0.05 },
    ...[-1, 1].flatMap(s => [{ a: [0.75 * s, 2.35, 1.35], r: 1, s: [0.1, 0.62, 0.5], c: '#7d818a', k: 0.08 }, { a: [0.26 * s, 1.9, 2.1], b: [0.32 * s, 1.55, 2.75], r: 0.07, r2: 0.025, c: '#f3ead2', k: 0.03 }, { a: [0.48 * s, 1.5, 0.75], b: [0.48 * s, 0.2, 0.78], r: 0.31, r2: 0.22, c: G, k: 0.2 }, { a: [0.48 * s, 1.5, -0.95], b: [0.48 * s, 0.2, -0.98], r: 0.33, r2: 0.22, c: G, k: 0.2 }]),
    { a: [0, 2.1, -1.6], b: [0, 1.2, -1.75], r: 0.06, r2: 0.035, c: G, k: 0.05 },
  ], { res: 100 }); },
  giraffe: () => { const A = '#e0b25e', B = '#9a5b27'; return clay([
    { a: [0, 2.2, -0.6], b: [0, 2.5, 0.5], r: 0.42, r2: 0.44, c: A, k: 0.25 }, { a: [0, 2.75, 0.75], b: [0, 4.7, 1.35], r: 0.25, r2: 0.13, c: A, k: 0.2 }, { a: [0, 4.85, 1.4], b: [0, 4.6, 1.9], r: 0.15, r2: 0.08, c: A, k: 0.08 },
    ...[-1, 1].flatMap(s => [{ a: [0.07 * s, 4.98, 1.36], b: [0.08 * s, 5.16, 1.34], r: 0.025, r2: 0.035, c: B, k: 0.02 }, { a: [0.13 * s, 4.92, 1.32], b: [0.27 * s, 4.95, 1.28], r: 0.045, r2: 0.02, c: A, k: 0.03 }, { a: [0.2 * s, 2.15, 0.55], b: [0.2 * s, 0.1, 0.55], r: 0.15, r2: 0.065, c: A, k: 0.12 }, { a: [0.2 * s, 2.0, -0.65], b: [0.2 * s, 0.1, -0.68], r: 0.17, r2: 0.065, c: A, k: 0.12 }]),
    { a: [0, 2.3, -1.0], b: [0, 1.4, -1.12], r: 0.04, r2: 0.03, c: B, k: 0.04 },
  ], { res: 120, paint: (x, y, z) => (Math.sin(10 * z + 1.1 * Math.sin(7 * y)) + Math.sin(9 * y + 1.3 * Math.sin(8 * z)) + 0.8 * Math.sin(12 * x) > -0.1 && y > 1.1 && y < 4.75 ? B : null) }); },
  shark: () => { const G = '#69798a', W = '#e8ebee'; const fin = (a, b, r, r2) => ({ a, b, r, r2, c: G, k: 0.08 }); return clay([
    { a: [0, 0.75, 0.4], r: 1, s: [0.5, 0.56, 1.9], c: G, k: 0.2 }, { a: [0, 0.72, -1.2], b: [0, 0.8, -2.3], r: 0.3, r2: 0.09, c: G, k: 0.25 }, fin([0, 1.2, 0.35], [0, 1.75, -0.05], 0.12, 0.03), fin([0, 1.15, 0.1], [0, 1.55, -0.08], 0.1, 0.03), fin([0, 0.8, -2.3], [0, 1.5, -2.85], 0.09, 0.03), fin([0, 0.8, -2.3], [0, 0.35, -2.65], 0.08, 0.03),
    ...[-1, 1].flatMap(s => [fin([0.4 * s, 0.6, 0.7], [1.1 * s, 0.35, 0.25], 0.11, 0.03), { a: [0.33 * s, 0.9, 1.6], r: 0.05, c: '#111217', k: 0.01 }]),
  ], { res: 110, paint: (x, y, z, n) => (n[1] < -0.15 && y < 0.8 && z > -1.8 ? W : null) }); },
  penguin: () => clay([
    { a: [0, 0.47, 0], r: 1, s: [0.2, 0.41, 0.19], c: '#22252d', k: 0.08 }, { a: [0, 0.47, 0.06], r: 1, s: [0.16, 0.35, 0.16], c: '#f2f2ee', k: 0.02 }, { a: [0, 0.93, 0.01], r: 0.115, c: '#22252d', k: 0.08 }, { a: [0, 0.92, 0.12], b: [0, 0.91, 0.2], r: 0.028, r2: 0.012, c: ORG, k: 0.015 },
    ...[-1, 1].flatMap(s => [{ a: [0.19 * s, 0.7, 0], b: [0.27 * s, 0.38, -0.02], r: 0.045, r2: 0.03, c: '#22252d', k: 0.03 }, { a: [0.09 * s, 0.05, 0.0], b: [0.1 * s, 0.035, 0.14], r: 0.045, r2: 0.04, c: ORG, k: 0.02 }]),
  ], { res: 84 }),
  octopus: () => { const P = '#b8487a'; const arm = (t) => { const c = Math.cos(t), s = Math.sin(t), q = Math.cos(t + 0.5), w = Math.sin(t + 0.5); return [{ a: [0.25 * c, 0.5, 0.25 * s], b: [0.75 * c, 0.16, 0.75 * s], r: 0.16, r2: 0.12, c: P, k: 0.1 }, { a: [0.75 * c, 0.16, 0.75 * s], b: [1.25 * q, 0.12, 1.25 * w], r: 0.12, r2: 0.08, c: P, k: 0.06 }, { a: [1.25 * q, 0.12, 1.25 * w], b: [1.45 * q, 0.3, 1.45 * w], r: 0.08, r2: 0.03, c: P, k: 0.04 }]; }; return clay([{ a: [0, 1.15, -0.08], r: 1, s: [0.46, 0.56, 0.5], c: P, k: 0.2 }, { a: [0, 0.6, 0], r: 0.34, c: P, k: 0.2 }, ...Array.from({ length: 8 }, (_, i) => arm(Math.PI * i / 4 + 0.39)).flat(), ...[-1, 1].flatMap(s => [{ a: [0.2 * s, 0.86, 0.36], r: 0.1, c: '#f4f1e8', k: 0.02 }, { a: [0.21 * s, 0.86, 0.45], r: 0.045, c: '#15151a', k: 0.008 }])], { res: 104 }); },
  chicken: () => clay([
    { a: [0, 0.3, -0.02], r: 1, s: [0.13, 0.14, 0.19], c: '#f3efe6', k: 0.06 }, { a: [0, 0.38, 0.12], b: [0, 0.52, 0.17], r: 0.065, r2: 0.045, c: '#f3efe6', k: 0.05 }, { a: [0, 0.55, 0.18], r: 0.055, c: '#f3efe6', k: 0.03 }, { a: [0, 0.545, 0.235], b: [0, 0.535, 0.27], r: 0.018, r2: 0.006, c: YEL, k: 0.008 }, { a: [0, 0.61, 0.16], b: [0, 0.605, 0.21], r: 0.022, c: RED, k: 0.015 }, { a: [0, 0.49, 0.225], r: 0.02, c: RED, k: 0.01 }, { a: [0, 0.38, -0.17], b: [0, 0.52, -0.27], r: 0.07, r2: 0.03, c: '#f3efe6', k: 0.05 },
    ...[-1, 1].flatMap(s => [{ a: [0.06 * s, 0.2, 0], b: [0.06 * s, 0.03, 0.01], r: 0.018, r2: 0.012, c: YEL, k: 0.02 }, { a: [0.06 * s, 0.015, -0.02], b: [0.06 * s, 0.012, 0.07], r: 0.013, c: YEL, k: 0.01 }]),
  ], { res: 84 }),
};
const beast = (name) => (b) => b.mesh(once(name, beasts[name]));

// ---------- vehicles ----------
const GLASS = '#26313d';
// cabin glass on a hull: thin boxes laid on would look messy, so windows are darker hull slices
const arch = (z, r, y, n = 9) => Array.from({ length: n }, (_, i) => { const t = Math.PI * i / (n - 1); return [z - r * Math.cos(t), y + r * Math.sin(t) * 0.96]; }); // back to front, over the wheel
function carBody(b, o) {
  const C = o.color || '#b23a32', y0 = 0.26;
  const lo = [[-2.3, y0 + 0.02], ...arch(-1.4, 0.4, y0 + 0.02), ...arch(1.42, 0.4, y0 + 0.02), [2.28, y0], [2.4, 0.42], [2.4, 0.6], [2.28, 0.72], [1.9, 0.82], [1.15, 0.94], [0.2, 0.96], [-1.0, 0.97], [-1.7, 0.99], [-2.2, 0.96], [-2.38, 0.86], [-2.42, 0.55], [-2.38, 0.36]];
  b.color(C, 'metal').hull(lo, (z, y) => lerp(0.91, 0.74, (Math.abs(z) - 1.7) / 0.8) * (y > 0.9 ? 0.95 : y < 0.35 ? 0.96 : 1)); b.color('#15171b').box(0, 0.2, 0, 1.5, 0.12, 4.3);
  const W = (z, y) => lerp(0.83, 0.6, (y - 0.94) / 0.48);
  b.color(GLASS, 'metal').hull([[1.12, 0.93], [0.78, 1.14], [0.38, 1.34], [0.05, 1.415], [-0.75, 1.42], [-1.15, 1.35], [-1.55, 1.17], [-1.85, 0.96]], W);
  b.color(C, 'metal').hull([[0.34, 1.35], [0.05, 1.425], [-0.35, 1.45], [-0.75, 1.43], [-1.18, 1.34], [-0.75, 1.4], [0.05, 1.395]], (z, y) => W(z, y) + 0.015);
  for (const s of [-1, 1]) { for (const [z0, z1, y1] of [[1.08, 0.36, 1.35], [-0.22, -0.26, 1.4], [-1.8, -1.22, 1.3]]) b.rod([0.825 * s, 0.94, z0], [lerp(0.83, 0.6, (y1 - 0.94) / 0.48) * s, y1, z1], 0.035, 0.03, 8); b.rbox(0.97 * s, 0.95, 0.86, 0.17, 0.12, 0.1, 0.045); b.color('#f6f1dc', 'glow').rbox(0.6 * s, 0.62, 2.3, 0.34, 0.1, 0.16, 0.04); b.color('#b01a1a', 'glow').rbox(0.6 * s, 0.74, -2.36, 0.34, 0.1, 0.12, 0.035); b.color(C, 'metal'); }
  b.color('#15171b').rbox(0, 0.36, 2.37, 1.1, 0.16, 0.08, 0.03); wheels(b, [-0.82, 0.82], [1.42, -1.4], 0.33, 0.21);
}
// pickup: closed cab or hollow with glass you can roll down
function pickup(b, o) {
  const C = o.color || '#c9ced4', D = '#17191e';
  b.color(C, 'metal').hull([[1.45, 0.46], ...arch(1.95, 0.49, 0.42).filter(p => p[0] > 1.46), [2.86, 0.46], [2.93, 0.72], [2.9, 1.02], [2.72, 1.09], [1.45, 1.17]], (z, y) => lerp(0.99, 0.9, (z - 2.2) / 0.75) * (y > 1.06 ? 0.94 : 1)); // hood
  b.color(D).rbox(0, 0.6, 2.9, 1.5, 0.4, 0.12, 0.05).box(0, 0.36, -0.1, 1.2, 0.16, 5.2); for (const s of [-1, 1]) b.color('#f6f1dc', 'glow').rbox(0.81 * s, 0.8, 2.82, 0.28, 0.2, 0.16, 0.04);
  b.color(CHROME, 'metal').rbox(0, 0.4, 2.98, 1.86, 0.18, 0.12, 0.05).rbox(0, 0.42, -2.95, 1.8, 0.16, 0.14, 0.05);
  if (!o.hollow) {
    b.color(C, 'metal').hull([[1.45, 0.42], [1.45, 1.16], [-0.62, 1.16], [-0.62, 0.42]], () => 0.985);
    const W = (z, y) => lerp(0.94, 0.74, (y - 1.12) / 0.72); b.color(GLASS, 'metal').hull([[1.45, 1.12], [1.0, 1.58], [0.66, 1.82], [-0.46, 1.86], [-0.62, 1.12]], W); b.color(C, 'metal').hull([[0.74, 1.78], [0.5, 1.89], [-0.3, 1.93], [-0.54, 1.86], [-0.5, 1.8]], () => 0.76);
    for (const s of [-1, 1]) for (const [z0, z1] of [[1.42, 0.7], [0.36, 0.34], [-0.58, -0.48]]) b.rod([0.94 * s, 1.14, z0], [0.75 * s, 1.85, z1], 0.035, 0.03, 8);
  } else cabin(b, C, { x: 0.94, z0: -0.62, z1: 1.45, floor: 0.5, belt: 1.12, roof: 1.9, roofZ0: -0.5, roofZ1: 0.72, taper: 0.8, open: o.windows });
  for (const s of [-1, 1]) b.color(C, 'metal').rbox(1.07 * s, 1.16, 1.12, 0.17, 0.22, 0.1, 0.04);
  // bed: floor, sides, tailgate, all real walls so the air can drop in
  const bedSide = [[-2.9, 0.5], ...arch(-1.75, 0.49, 0.5), [-0.64, 0.5], [-0.64, 1.22], [-2.9, 1.22]];
  b.color(C, 'metal'); for (const s of [-1, 1]) b.at(0.95 * s, 0, 0, (q) => q.hull(bedSide, () => 0.04)); b.box(0, 0.6, -1.76, 1.86, 0.1, 2.26).box(0, 0.5, -0.66, 1.9, 0.72, 0.07); for (const s of [-1, 1]) b.box(0.78 * s, 0.6, -1.75, 0.3, 0.38, 1.0);
  if (o.tailgate === 'up') b.box(0, 0.5, -2.87, 1.9, 0.72, 0.06); else if (o.tailgate === 'down') b.box(0, 0.62, -3.2, 1.8, 0.05, 0.62);
  if (o.tailgate !== 'down') for (const s of [-1, 1]) b.color('#b01a1a', 'glow').rbox(0.94 * s, 0.78, -2.9, 0.1, 0.3, 0.05, 0.02); if (o.cover) b.color(DK).box(0, 1.2, -1.76, 1.94, 0.04, 2.28);
  wheels(b, [-0.86, 0.86], [1.95, -1.75], 0.4, 0.25);
}
// Hollow cabin: glass and roof are thin walls, side windows can be left open. open: list of fl, fr, rl, rr (or 'all', 'none')
function cabin(b, C, q) {
  const { x, z0, z1, floor, belt, roof, roofZ0, roofZ1, taper } = q, tx = x * taper, open = q.open === 'all' ? ['fl', 'fr', 'rl', 'rr'] : q.open === 'none' || !q.open ? [] : q.open === 'front' ? ['fl', 'fr'] : q.open === 'rear' ? ['rl', 'rr'] : q.open === 'driver' ? ['fl'] : q.open === 'cross' ? ['fl', 'rr'] : String(q.open).split(/[,\s]+/);
  const mid = (z0 + z1) / 2 - 0.12, top = (z) => lerp(z, Math.max(roofZ0, Math.min(roofZ1, z)), 1);
  b.color(C, 'metal'); b.box(0, floor, (z0 + z1) / 2, 2 * x, 0.06, z1 - z0); for (const s of [-1, 1]) b.box((x - 0.03) * s, floor, (z0 + z1) / 2, 0.06, belt - floor, z1 - z0); b.box(0, floor, z0 + 0.03, 2 * x, belt - floor, 0.06).box(0, floor, z1 - 0.03, 2 * x, belt - floor, 0.06);
  b.as('shell', (s) => {
    s.color(C, 'metal').sheet([-tx, roof, roofZ1], [tx, roof, roofZ1], [tx, roof, roofZ0], [-tx, roof, roofZ0]);
    s.color('#8fb0c8', 'glass').sheet([-x, belt, z1 - 0.03], [x, belt, z1 - 0.03], [tx, roof, roofZ1], [-tx, roof, roofZ1]).sheet([x, belt, z0 + 0.03], [-x, belt, z0 + 0.03], [-tx, roof, roofZ0], [tx, roof, roofZ0]);
    for (const sd of [-1, 1]) { // the driver sits on +x when the car faces +z (left-hand drive)
      const name = sd > 0 ? 'l' : 'r', X = (x - 0.02) * sd, T = tx * sd;
      s.color('#8fb0c8', 'glass'); if (!open.includes('f' + name)) s.sheet([X, belt, mid], [X, belt, z1 - 0.35], [T, roof, top(roofZ1 - 0.02)], [T, roof, mid]);
      else s.as('look', (g) => g.color('#ffffff', 'glow').rod([X, belt, mid + 0.04], [X, belt, z1 - 0.4], 0.008)); if (!open.includes('r' + name)) s.color('#8fb0c8', 'glass').sheet([X, belt, z0 + 0.12], [X, belt, mid], [T, roof, mid], [T, roof, top(roofZ0 + 0.06)]);
      s.color(C, 'metal').sheet([X, belt, z1 - 0.35], [X, belt, z1 - 0.03], [T, roof, roofZ1], [T, roof, roofZ1 - 0.03]).sheet([X, belt, z0 + 0.03], [X, belt, z0 + 0.12], [T, roof, roofZ0 + 0.06], [T, roof, roofZ0]);
    }
  });
  for (const s of [-1, 1]) b.color(C, 'metal').rod([(x - 0.02) * s, belt, mid], [tx * s, roof, mid], 0.035);
  b.zone('cabin', (s) => { s.box(0, floor + 0.07, (z0 + z1) / 2, 2 * x - 0.14, belt - floor - 0.07, z1 - z0 - 0.14); s.hull([[z1 - 0.06, belt], [roofZ1, roof - 0.03], [roofZ0, roof - 0.03], [z0 + 0.06, belt]], (z, y) => lerp(x - 0.04, tx - 0.03, (y - belt) / (roof - belt))); });
  b.color('#3a3f48'); b.rbox(0, floor + 0.3, z1 - 0.32, 2 * x - 0.14, 0.34, 0.36, 0.08); for (const s of [-1, 1]) for (const z of z1 - z0 > 1.9 ? [mid + 0.32, mid - 0.62] : [mid + 0.2]) { b.rbox(0.42 * s, floor + 0.06, z, 0.5, 0.36, 0.5, 0.08); b.with(mul(move(0.42 * s, floor + 0.3, z - 0.24), rot('x', -12)), (c) => c.rbox(0, 0, 0, 0.5, 0.62, 0.14, 0.06).rbox(0, 0.64, 0, 0.26, 0.18, 0.1, 0.04)); }
}
function semi(b, o) {
  const C = o.color || '#b92f2b', off = o.trailer ? 7.2 : 0; // origin at the middle of the whole rig
  b.at(0, 0, off, (t) => {
    t.color(DK).box(0, 0.75, -0.6, 0.9, 0.3, 6.6);
    t.color(C, 'metal').hull([[3.15, 0.75], [3.2, 1.35], [3.05, 1.85], [1.25, 2.08], [1.25, 0.75]], (z, y) => lerp(0.92, 0.72, (z - 1.6) / 1.5) * (y > 1.8 ? 0.9 : 1)); // hood
    t.color(CHROME, 'metal').rbox(0, 0.95, 3.14, 1.1, 0.85, 0.14, 0.05).rbox(0, 0.42, 3.32, 2.4, 0.42, 0.3, 0.1);
    for (const s of [-1, 1]) t.color(C, 'metal').at(1.0 * s, 0, 0, (q) => q.hull([...arch(2.22, 0.6, 0.62), [3.02, 0.62], [3.0, 1.2], [2.6, 1.42], [1.9, 1.42], [1.4, 1.1], [1.4, 0.62]], () => 0.19));
    t.color(C, 'metal').rbox(0, 0.85, 0.35, 2.36, 2.1, 1.85, 0.14).rbox(0, 0.85, -1.25, 2.4, 2.35, 1.5, 0.12); t.hull([[1.1, 2.9], [0.2, 3.75], [-1.9, 4.0], [-1.95, 2.95]], (z, y) => (y > 3.3 ? 1.1 : 1.16)); // sleeper and roof fairing
    t.color(GLASS, 'metal').with(mul(move(0, 2.12, 1.27), rot('x', -8)), (g) => g.rbox(0, 0, 0, 2.1, 0.72, 0.08, 0.04)); for (const s of [-1, 1]) t.rbox(1.18 * s, 2.1, 0.55, 0.06, 0.62, 0.85, 0.03);
    for (const s of [-1, 1]) { t.color('#f6f1dc', 'glow').rbox(0.92 * s, 1.05, 3.05, 0.32, 0.24, 0.16, 0.05); t.color(CHROME, 'metal').cyl(1.12 * s, 1.0, -0.45, 0.1, 3.0, 16).with(mul(move(0.95 * s, 0.75, 0.2), rot('x', 90)), (q) => q.cyl(0, -0.7, 0, 0.33, 1.5, 20)); t.color(DK).rbox(1.42 * s, 1.95, 1.2, 0.16, 0.62, 0.1, 0.04); t.color(CHROME, 'metal').rod([1.16 * s, 2.3, 1.12], [1.4 * s, 2.3, 1.2], 0.025); }
    wheels(t, [-1.06, 1.06], [2.22], 0.52, 0.3); wheels(t, [-0.95, 0.95], [-2.35, -3.6], 0.52, 0.56); t.color(DK).rbox(0, 1.06, -3.0, 1.1, 0.12, 1.1, 0.05);
  });
  if (o.trailer) { // 53-foot box
    b.color(o.box || '#e9ebee').rbox(0, 1.22, -3.0, 2.6, 2.86, 16.15, 0.05); b.color('#9aa1ab', 'metal').box(0, 1.1, -3.0, 2.5, 0.14, 16.1); b.color(DK).box(0, 0.75, -9.3, 1.0, 0.36, 3.4); wheels(b, [-0.95, 0.95], [-8.7, -9.95], 0.52, 0.56);
    for (const s of [-1, 1]) { b.color(DK).box(0.75 * s, 0.1, 2.0, 0.12, 1.02, 0.12); if (o.skirts) b.color('#d4d8dd').box(1.24 * s, 0.4, -2.9, 0.04, 0.82, 9.4); }
    b.color('#a01616', 'glow').rbox(1.05, 1.25, -11.08, 0.3, 0.1, 0.06, 0.02).rbox(-1.05, 1.25, -11.08, 0.3, 0.1, 0.06, 0.02);
  }
}
function bus(b) {
  b.color('#f0b323').rbox(0, 0.62, -0.9, 2.44, 2.5, 9.6, 0.25, 5); b.hull([[5.75, 0.62], [5.8, 1.25], [5.65, 1.6], [3.8, 1.72], [3.8, 0.62]], (z) => lerp(1.12, 0.88, (z - 4.2) / 1.5));
  b.color(GLASS, 'metal').rbox(0, 1.85, 3.88, 2.1, 0.85, 0.1, 0.06); for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) b.rbox(1.215 * s, 1.95, 2.9 - i * 0.98, 0.04, 0.62, 0.78, 0.02); b.color(DK).box(1.225 * s, 1.35, -0.9, 0.03, 0.07, 9.3).box(1.225 * s, 1.0, -0.9, 0.03, 0.07, 9.3); b.color('#f6f1dc', 'glow').rbox(0.85 * s, 0.95, 5.72, 0.26, 0.24, 0.12, 0.04); b.color(GLASS, 'metal'); }
  b.color(DK).rbox(0, 0.5, 5.86, 2.3, 0.3, 0.16, 0.05).rbox(0, 0.5, -5.75, 2.3, 0.3, 0.16, 0.05); wheels(b, [-1.05, 1.05], [4.5], 0.5, 0.28); wheels(b, [-0.95, 0.95], [-3.3], 0.5, 0.5);
}
function plane(b) { // light four-seater
  const W = '#eef1f4', R = '#c23a34'; b.mesh(once('plane', () => clay([{ a: [0, 1.35, 2.0], b: [0, 1.4, 0.2], r: 0.46, r2: 0.6, c: W, k: 0.2 }, { a: [0, 1.4, 0.2], b: [0, 1.5, -3.6], r: 0.58, r2: 0.16, c: W, k: 0.25 }, { a: [0, 1.85, 0.35], r: 1, s: [0.52, 0.42, 0.95], c: GLASS, k: 0.12 }], { res: 96 })));
  b.color(W).with(move(0, 2.16, 0.35), (q) => q.hull([[0.8, 0], [0.75, 0.08], [0.45, 0.16], [-0.8, 0.02], [-0.8, -0.01]], () => 5.5)); b.color(R).hull([[-3.0, 1.55], [-3.85, 2.75], [-4.2, 2.75], [-4.0, 1.5]], () => 0.035); b.color(W).with(move(0, 1.62, -3.75), (q) => q.hull([[0.35, 0], [0.3, 0.05], [-0.5, 0.01], [-0.5, -0.01]], () => 1.7));
  for (const s of [-1, 1]) { b.color(W).rod([0.5 * s, 1.1, 0.5], [2.7 * s, 2.14, 0.4], 0.035); b.rod([0.35 * s, 0.95, 0.1], [1.15 * s, 0.25, 0.05], 0.05); wheel(b, 1.2 * s, 0.2, 0.05, 0.2, 0.15); } b.rod([0, 1.0, 1.75], [0, 0.2, 1.8], 0.045); wheel(b, 0, 0.19, 1.8, 0.19, 0.14); b.color(DK).with(mul(move(0, 1.35, 2.5), rot('z', 25)), (q) => q.rbox(0, -0.95, 0, 0.14, 1.9, 0.05, 0.02)); b.color(R).with(mul(move(0, 1.35, 2.44), rot('x', 90)), (q) => q.lathe(0, 0, 0, [[0.2, 0], [0.15, 0.14], [0, 0.24]], 18));
}
function rocket(b) { b.color('#eceff3', 'metal').lathe(0, 0.9, 0, [[0.55, 0], [0.82, 0.8], [0.85, 2.6], [0.72, 4.2], [0.45, 5.4], [0.0, 6.4]], 32); b.color(RED).lathe(0, 0.9, 0, [[0.46, 5.36], [0.3, 5.9], [0, 6.43]], 32).lathe(0, 0.9, 0, [[0.86, 2.55], [0.865, 2.95], [0.83, 2.95]], 32); b.color(DK, 'metal').lathe(0, 0.45, 0, [[0.5, 0], [0.3, 0.45]], 24); for (let i = 0; i < 4; i++) b.color(RED).with(rot('y', 45 + 90 * i), (q) => q.hull([[0.7, 2.2], [1.45, 0.6], [1.45, 0.0], [1.2, 0.0], [0.62, 0.95]], () => 0.05)); b.color('#5fb2e6', 'glass').ball(0, 4.1, 0.72, 0.27, 0.27, 0.12); }
function balloon(b, o) {
  // envelope is a thin sheet open at the bottom; colours run in gores
  const S = [['#d8342c', '#f4c430', '#2c67b8'], ['#e2572b', '#f7e3b0', '#3a8f8a'], ['#7a3fa0', '#f2c230', '#e0567f']][o.paint || 0]; const prof = [[1.3, 3.2], [2.3, 4.6], [4.2, 7.0], [6.4, 9.8], [7.7, 12.4], [8.1, 14.6], [7.5, 17.0], [5.9, 19.0], [3.4, 20.4], [0, 20.9]]; const G = 24;
  b.as('shell', (q) => { for (let g = 0; g < G; g++) { q.color(S[Math.floor(g / 2) % 3]); for (let k = 0; k < prof.length - 1; k++) { const a0 = Math.PI * 2 * g / G, a1 = Math.PI * 2 * (g + 1) / G, p = (r, y, a) => [r * Math.cos(a), y, r * Math.sin(a)]; const [r0, y0] = prof[k], [r1, y1] = prof[k + 1]; q.sheet(p(r0, y0, a1), p(r0, y0, a0), p(Math.max(r1, 1e-3), y1, a0), p(Math.max(r1, 1e-3), y1, a1)); } } });
  b.zone('hot', (q) => q.lathe(0, 0, 0, prof.map(([r, y]) => [Math.max(r - 0.05, 0), y]), 24));
  b.color('#8a5a34').box(0, 0.0, 0, 1.5, 0.1, 1.2); for (const s of [-1, 1]) b.box(0.72 * s, 0.1, 0, 0.07, 1.05, 1.2).box(0, 0.1, 0.57 * s, 1.5, 1.05, 0.07); b.color(CHROME, 'metal'); for (const x of [-1, 1]) for (const z of [-1, 1]) { b.rod([0.68 * x, 1.1, 0.54 * z], [0.3 * x, 2.35, 0.24 * z], 0.02); b.as('look', (q) => q.color(DK).rod([0.68 * x, 1.1, 0.54 * z], [0.92 * x, 3.2, 0.92 * z], 0.015)); } b.rbox(0, 2.3, 0, 0.66, 0.14, 0.5, 0.04).cyl(0, 2.42, 0, 0.16, 0.2);
  b.zone('flame', (q) => q.cyl(0, 2.65, 0, 0.35, 1.2)); b.as('look', (q) => q.color('#ffb03a', 'glow').lathe(0, 2.6, 0, [[0.1, 0], [0.2, 0.35], [0.12, 0.9], [0, 1.4]], 14));
}

// ---------- home ----------
const legs = (b, w, d, h, r, inset = 0.06) => { for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(x * (w / 2 - inset), 0, z * (d / 2 - inset), r, h, r); };
const couch = (b, o) => { const C = o.color || '#4d6f8f'; b.color(C).rbox(0, 0.12, 0, 2.1, 0.3, 0.92, 0.06).rbox(0, 0.12, -0.36, 2.1, 0.74, 0.24, 0.08); for (const s of [-1, 1]) b.rbox(0.96 * s, 0.12, 0.02, 0.2, 0.52, 0.94, 0.08).rbox(0.43 * s, 0.38, 0.1, 0.84, 0.15, 0.7, 0.06); b.color(DK); legs(b, 2.0, 0.86, 0.12, 0.06); };
const bed = (bb, o) => bb.with(rot('y', 180), (b) => { const [w, l] = { twin: [0.97, 1.9], queen: [1.52, 2.03], king: [1.93, 2.03] }[o.size] || [1.52, 2.03]; b.color(WOOD).box(0, 0, 0, w + 0.06, 0.3, l + 0.04).rbox(0, 0, l / 2 + 0.05, w + 0.1, 1.05, 0.07, 0.03); b.color('#e8e6e1').rbox(0, 0.3, 0, w, 0.27, l, 0.07); for (const x of w > 1.2 ? [-w / 4, w / 4] : [0]) b.color(WHITE).rbox(x, 0.55, l / 2 - 0.3, Math.min(w * 0.42, 0.68), 0.12, 0.42, 0.06); if (o.blanket) b.color('#5577a3').rbox(0, 0.5, -0.28, w + 0.06, 0.1, l - 0.66, 0.05); });
const desk = (b) => { b.color(WOOD2).box(0, 0.71, 0, 1.4, 0.04, 0.7); b.color(DK); legs(b, 1.4, 0.7, 0.71, 0.05, 0.04); };
const table = (b) => { b.color(WOOD).rbox(0, 0.71, 0, 1.6, 0.05, 0.9, 0.02); legs(b, 1.6, 0.9, 0.71, 0.07); };
const chair = (b) => { b.color(WOOD).box(0, 0.42, 0, 0.44, 0.04, 0.44).box(0, 0.46, -0.2, 0.44, 0.46, 0.035); legs(b, 0.44, 0.44, 0.42, 0.04, 0.03); };
const officechair = (b) => { b.color('#2c3038').rbox(0, 0.4, 0, 0.5, 0.1, 0.5, 0.05).rbox(0, 0.56, -0.22, 0.48, 0.66, 0.09, 0.05); b.color(MID, 'metal').cyl(0, 0.08, 0, 0.03, 0.34); for (let i = 0; i < 5; i++) b.with(rot('y', 72 * i), (q) => q.rod([0, 0.09, 0], [0, 0.06, 0.3], 0.022).ball(0, 0.035, 0.3, 0.035)); };
const fridge = (b, o) => { // real hollow box with a door, so an open one spills cold air
  const W = 0.9, D = 0.72, H = 1.78, t = 0.06; b.color('#dfe3e8', 'metal').box(0, 0, 0, W, 0.1, D).box(0, H - t, 0, W, t, D).box(0, 0.1, -D / 2 + t / 2, W, H - 0.1, t); for (const s of [-1, 1]) b.box(s * (W / 2 - t / 2), 0.1, 0, t, H - 0.1, D); b.color('#f4f7fa').box(0, 1.18, -0.02, W - 2 * t, 0.05, D - 0.1); b.as('look', (q) => { q.color('#cfe6f5', 'glass'); for (const y of [0.45, 0.8]) q.box(0, y, -0.02, W - 2 * t, 0.015, D - 0.16); for (let i = 0; i < 7; i++) q.color([RED, YEL, GREEN, ORG, '#e8e2d0', BLUE, '#7a3fa0'][i]).box(-0.3 + 0.1 * i, i % 2 ? 0.47 : 0.82, 0.02, 0.07, 0.14 + 0.02 * (i % 3), 0.09); });
  b.zone('cold', (q) => q.box(0, 0.12, 0, W - 2 * t, H - 0.2, D - t - 0.04)); b.zone('coil', (q) => q.box(0, 0.1, -D / 2 - 0.05, W - 0.1, 1.5, 0.1));
  const door = (q) => q.color('#e9edf1', 'metal').rbox(W / 2, 0.1, 0.035, W, H - 0.1, 0.07, 0.02).color(MID, 'metal').rbox(W - 0.08, 0.75, 0.1, 0.03, 0.6, 0.04, 0.012); b.at(-W / 2, 0, D / 2, door, o.door === 'open' ? -105 : 0); };
const stove = (b, o) => { b.color('#d9dde2', 'metal').rbox(0, 0, 0, 0.76, 0.91, 0.66, 0.02).box(0, 0.91, -0.3, 0.76, 0.16, 0.06); b.color(DK, 'glass').rbox(0, 0.2, 0.335, 0.6, 0.42, 0.02, 0.01); for (const x of [-1, 1]) for (const z of [-1, 1]) b.color(o.on ? '#ff6a2b' : '#33363c', o.on ? 'glow' : 'matte').cyl(0.19 * x, 0.91, 0.02 + 0.15 * z, 0.1, 0.012, 24); b.zone('burner', (q) => q.box(0, 0.93, 0.02, 0.6, 0.12, 0.5)); };
const pot = (b) => { b.color(CHROME, 'metal').lathe(0, 0, 0, [[0.13, 0], [0.14, 0.02], [0.14, 0.17], [0.15, 0.18]], 28); b.zone('steam', (q) => q.cyl(0, 0.18, 0, 0.12, 0.08)); };
const bathtub = (b, o) => { b.color(WHITE).with(scaleM(1, 1, 1), (q) => { q.box(0, 0.02, 0, 0.8, 0.12, 1.6); for (const s of [-1, 1]) q.rbox(0.37 * s, 0.02, 0, 0.09, 0.56, 1.7, 0.04).rbox(0, 0.02, 0.81 * s, 0.82, 0.56, 0.09, 0.04); }); b.color('#69b9dd', 'glass').box(0, 0.14, 0, 0.66, 0.3, 1.54); b.color(CHROME, 'metal').rod([0, 0.58, -0.8], [0, 0.78, -0.8], 0.02).rod([0, 0.78, -0.8], [0, 0.74, -0.64], 0.018); void o; };
// Lid down: real lids sit on small feet, so about 1 cm stays open all round. That slit is
// thinner than an air cell, so the solver sees the lid a little higher (ghost) with a
// screen under it (crack) that lets through as much air as the slit would.
const toilet = (b, o) => { b.color(WHITE).rbox(0, 0.36, -0.27, 0.42, 0.42, 0.2, 0.04); b.lathe(0, 0, 0.0, [[0.13, 0], [0.12, 0.18], [0.16, 0.26]], 24);
  b.with(scaleM(0.82, 1, 1.12), (q) => { q.as('shell', (s) => s.lathe(0, 0.2, 0.08, [[0.06, 0], [0.15, 0.06], [0.21, 0.2]], 28, 0)); q.lathe(0, 0.4, 0.08, [[0.165, 0], [0.225, 0], [0.225, 0.03], [0.165, 0.03], [0.165, 0]], 28, 0.03); }); b.as('look', (q) => q.color('#7fc6e6', 'glass').cyl(0, 0.27, 0.09, 0.13, 0.01, 20)); b.zone('flush', (q) => q.with(scaleM(0.82, 1, 1.12), (s) => s.cyl(0, 0.28, 0.08, 0.075, 0.11, 16)));
  b.color('#f7f8f9'); if (o.lid === 'down') b.with(scaleM(0.82, 1, 1.12), (q) => { q.as('look', (w) => w.cyl(0, 0.445, 0.08, 0.232, 0.028, 28)); q.as('ghost', (w) => w.cyl(0, 0.49, 0.08, 0.235, 0.03, 28)); q.as('crack', (w) => w.lathe(0, 0.425, 0.08, [[0.14, 0], [0.235, 0], [0.235, 0.07], [0.14, 0.07], [0.14, 0]], 28, 0.07), { k: 0.012 }); }); else b.with(mul(move(0, 0.44, -0.15), rot('x', -80)), (q) => q.with(scaleM(0.82, 1, 1.05), (s) => s.cyl(0, 0, 0.24, 0.23, 0.028, 28))); };
const radiator = (b) => { b.color(WHITE); for (let i = 0; i < 10; i++) b.rbox(-0.45 + 0.1 * i, 0.1, 0, 0.085, 0.58, 0.1, 0.03); b.box(0, 0.13, 0, 1.0, 0.04, 0.05).box(0, 0.6, 0, 1.0, 0.04, 0.05); };
const radcover = (b, o) => { b.color(WOOD2); for (const s of [-1, 1]) b.box(0.6 * s, 0, 0, 0.03, 0.86, 0.26); if (o.top === 'solid') b.box(0, 0.86, 0.01, 1.28, 0.03, 0.3); else if (o.top === 'holes') b.as('porous', (q) => q.color('#caa070').box(0, 0.86, 0.01, 1.28, 0.03, 0.3), { k: 12 }); b.as('porous', (q) => q.color('#caa070').box(0, 0.1, 0.12, 1.17, 0.7, 0.03), { k: 12 }); b.color(WOOD2).box(0, 0.8, 0.12, 1.17, 0.06, 0.03); };
const heater = (b) => { b.color('#33373f').rbox(0, 0, 0, 0.28, 0.42, 0.2, 0.04); b.color('#ff7a33', 'glow').rbox(0, 0.1, 0.1, 0.2, 0.24, 0.015, 0.005); b.zone('blow', (q) => q.box(0, 0.16, 0.15, 0.17, 0.1, 0.1)); b.zone('return', (q) => q.box(0, 0.08, -0.15, 0.2, 0.28, 0.1)); };
const fireplace = (b, o) => { b.color('#8d4b3a').box(-0.62, 0, 0, 0.3, 1.1, 0.5).box(0.62, 0, 0, 0.3, 1.1, 0.5).box(0, 0.8, 0, 0.96, 0.3, 0.5).box(0, 0, -0.22, 0.96, 0.8, 0.06); b.color('#efe9dd').rbox(0, 1.1, 0.04, 1.7, 0.08, 0.62, 0.02); b.color('#5c3a22'); if (o.on !== false) { b.rod([-0.22, 0.07, 0], [0.22, 0.08, 0.02], 0.055).rod([-0.18, 0.15, -0.03], [0.2, 0.15, 0.05], 0.05); b.as('look', (q) => flames(q, 0, 0.16, 0, 0.3)); } b.zone('flame', (q) => q.box(0, 0.12, 0, 0.6, 0.3, 0.26)); };
const flames = (q, x, y, z, s) => { for (const [dx, dz, h, r] of [[0, 0, 1.2, 0.34], [-0.45, 0.1, 0.8, 0.24], [0.45, -0.1, 0.9, 0.25], [0.2, 0.35, 0.6, 0.2], [-0.2, -0.35, 0.65, 0.2]]) q.color('#ff8a1e', 'glow').lathe(x + dx * s, y, z + dz * s, [[r * s * 0.5, 0], [r * s, h * s * 0.25], [r * s * 0.6, h * s * 0.6], [0, h * s]], 10).color('#ffd75a', 'glow').lathe(x + dx * s, y, z + dz * s + r * s * 0.4, [[r * s * 0.3, 0], [r * s * 0.65, h * s * 0.2], [0, h * s * 0.65]], 10); };
const campfire = (b, o) => { b.color('#777c85'); for (let i = 0; i < 9; i++) { const a = Math.PI * 2 * i / 9; b.ball(0.5 * Math.cos(a), 0.08, 0.5 * Math.sin(a), 0.14, 0.11, 0.12, 12); } b.color('#5c3a22'); for (let i = 0; i < 5; i++) b.with(rot('y', 72 * i), (q) => q.rod([0.02, 0.36, 0], [0.34, 0.04, 0], 0.045)); if (o.on !== false) b.as('look', (q) => flames(q, 0, 0.12, 0, 0.55)); b.zone('flame', (q) => q.cyl(0, 0.3, 0, 0.26, 0.4)); };
const xmastree = (b, o) => { const H = o.height || 2.1, R = H * 0.3; b.color(WOOD).cyl(0, 0, 0, 0.05, 0.3); b.color(RED).lathe(0, 0, 0, [[0.2, 0], [0.24, 0.02], [0.2, 0.16]], 20); b.as('porous', (q) => { for (let t = 0; t < 4; t++) q.color(['#22592f', '#276636', '#2c713c', '#2f7a41'][t]).cone(0, 0.24 + (H - 0.3) * 0.22 * t, 0, R * (1 - 0.21 * t), R * 0.12, (H - 0.3) * (t === 3 ? 0.34 : 0.36), 22); }, { k: 1.6 }); b.as('look', (q) => { let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 46; i++) { const t = Math.floor(rnd() * 4), f = rnd(), a = rnd() * 6.283, r = R * (1 - 0.21 * t) * (1 - 0.86 * f) + 0.01, y = 0.26 + (H - 0.3) * (0.22 * t + 0.35 * f); q.color([RED, YEL, '#4aa3e0', '#e0567f', WHITE][i % 5], i % 2 ? 'glow' : 'metal').ball(r * Math.cos(a), y, r * Math.sin(a), 0.035, 0.035, 0.035, 10); } q.color('#ffd94a', 'glow').with(move(0, H - 0.04, 0), (w) => w.prism(Array.from({ length: 10 }, (_, i) => { const r = i % 2 ? 0.05 : 0.12, a = Math.PI / 2 + Math.PI * i / 5; return [r * Math.cos(a), 0.06 + r * Math.sin(a)]; }), 0, 0.03)); }); };
const tree = (b, o) => { const H = o.height || 5; b.color('#6b4a2e').cone(0, 0, 0, H * 0.04, H * 0.025, H * 0.5); b.as('porous', (q) => { for (const [x, y, z, r, c] of [[0, 0.72, 0, 0.27, '#3c7a3a'], [0.16, 0.58, 0.05, 0.19, '#468a42'], [-0.17, 0.6, -0.04, 0.2, '#356f35'], [0.02, 0.6, 0.17, 0.18, '#4b9147'], [0, 0.6, -0.17, 0.18, '#3a7638']]) q.color(c).ball(x * H, y * H, z * H, r * H, r * H * 0.9, r * H, 20); }, { k: 0.8 }); };
const pctower = (b) => { b.color('#1d2027').rbox(0, 0.02, 0, 0.22, 0.46, 0.46, 0.015); b.color('#2b3340', 'glass').box(0.112, 0.06, 0.0, 0.004, 0.38, 0.4); for (let i = 0; i < 3; i++) b.color(['#41d6ff', '#b56bff', '#ff5fa2'][i], 'glow').with(mul(move(0, 0.12 + 0.135 * i, 0.232), rot('x', 90)), (q) => q.torus(0, 0, 0, 0.055, 0.006, 24, 8)); b.zone('intake', (q) => q.box(0, 0.06, 0.27, 0.16, 0.38, 0.06)); b.zone('exhaust', (q) => q.box(0, 0.28, -0.27, 0.14, 0.15, 0.06)); };
const monitor = (b) => { b.color(DK).rbox(0, 0.1, 0, 0.62, 0.36, 0.035, 0.01).box(0, 0, -0.04, 0.24, 0.012, 0.18).box(0, 0, -0.05, 0.05, 0.2, 0.03); b.color('#3b86d8', 'glow').box(0, 0.115, 0.018, 0.59, 0.33, 0.003); };
const bookshelf = (b) => { b.color(WOOD); for (const s of [-1, 1]) b.box(0.44 * s, 0, 0, 0.03, 1.9, 0.3); b.box(0, 0, -0.14, 0.88, 1.9, 0.02); for (let i = 0; i < 6; i++) b.box(0, 0.04 + 0.365 * i, 0, 0.88, 0.025, 0.3); let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 5; i++) { let x = -0.41; while (x < 0.36) { const w = 0.025 + 0.035 * r(), h = 0.2 + 0.1 * r(); b.color([RED, BLUE, GREEN, YEL, '#7a5a9a', '#d8d2c2', ORG][Math.floor(r() * 7)]).box(x + w / 2, 0.066 + 0.365 * i, 0.01, w * 0.92, h, 0.2); x += w; } } };
const piano = (b) => { b.color('#17181c', 'metal').rbox(0, 0, -0.1, 1.5, 1.2, 0.4, 0.03).rbox(0, 0.6, 0.18, 1.5, 0.14, 0.34, 0.02); for (const s of [-1, 1]) b.box(0.7 * s, 0, 0.28, 0.07, 0.6, 0.07); b.color(WHITE).box(0, 0.742, 0.23, 1.3, 0.012, 0.16); b.color(DK); for (let i = 0; i < 36; i++) if (![2, 6].includes(i % 7)) b.box(-0.61 + i * 0.0355, 0.754, 0.2, 0.016, 0.012, 0.1); };
const tvset = (b) => { b.color(WOOD).rbox(0, 0, 0, 1.7, 0.45, 0.42, 0.02); b.color(DK).rbox(0, 0.5, 0, 1.45, 0.84, 0.05, 0.015).box(0, 0.45, 0, 0.4, 0.06, 0.2); b.color('#2f66a8', 'glow').box(0, 0.515, 0.027, 1.41, 0.8, 0.003); };
const hottub = (b, o) => { b.color(WOOD2).lathe(0, 0, 0, [[1.05, 0], [1.08, 0.86], [1.0, 0.9], [0.92, 0.86], [0.92, 0.74], [0, 0.74]], 36); b.color('#58b7de', 'glass').cyl(0, 0.745, 0, 0.92, 0.02, 36); b.zone('steam', (q) => q.cyl(0, 0.78, 0, 0.85, 0.07, 30)); void o; };

// fans, vents
const grill = (b, r, z) => b.as('look', (q) => { q.color('#aeb5bf', 'metal').with(mul(move(0, 0, z), rot('x', 90)), (w) => { for (const f of [1, 0.75, 0.5, 0.25]) w.torus(0, 0, 0, r * f, r * 0.014, 32, 6); for (let i = 0; i < 8; i++) w.with(rot('y', 22.5 * i), (s) => s.rod([-r, 0, 0], [r, 0, 0], r * 0.012, r * 0.012, 6)); }); });
const blades = (b, r, n, z, c) => b.as('look', (q) => { q.color(c).with(mul(move(0, 0, z), rot('x', 90)), (w) => { w.cyl(0, -0.02, 0, r * 0.2, 0.04, 16); for (let i = 0; i < n; i++) w.with(mul(rot('y', 360 * i / n), mul(move(r * 0.56, 0, 0), rot('x', 22))), (s) => s.rbox(0, -0.004, 0, r * 0.74, 0.008, r * 0.42, 0.004, 2)); }); });
const boxfan = (b) => { const s = 0.5, t = 0.12; b.color('#e6e9ed'); for (const k of [-1, 1]) b.box(0.265 * k, 0.04, 0, 0.03, 0.56, t).box(0, 0.32 + 0.265 * k - 0.015, 0, s + 0.06, 0.03, t); b.at(0, 0.32, 0, (q) => { blades(q, 0.23, 5, 0, '#9fc3dd'); grill(q, 0.24, 0.055); q.zone('blades', (w) => w.box(0, -0.25, 0, 0.5, 0.5, 0.1)); }); };
// An open fan's air squeezes to about half its width past the blades, so the pushing disc
// is wider than the blades. Checked against EU fan labels (IEC 60879, 40 cm fans, measured
// three blade-widths away: 2.1 to 3.3 m/s and 33 to 59 cubic metres a minute).
const pedfan = (b, o) => { const H = o.height || 1.2; b.color('#2f343c').cyl(0, 0, 0, 0.2, 0.03).cyl(0, 0.03, 0, 0.016, H - 0.15); b.with(mul(move(0, H, 0), rot('x', -(o.tilt || 0))), (q) => { q.color('#2f343c').with(rot('x', 90), (w) => w.lathe(0, -0.2, 0, [[0.05, 0], [0.07, 0.05], [0.07, 0.14]], 16)); blades(q, 0.2, 3, 0.02, '#8fb6d4'); grill(q, 0.22, 0.08); q.zone('blades', (w) => w.with(rot('x', 90), (c) => c.cyl(0, -0.03, 0, 0.32, 0.1, 24))); }); };
const deskfan = (b, o) => b.with(scaleM(0.62), (q) => pedfan(q, { height: 0.5, tilt: o.tilt || 0 }));
const ceilfan = (b, o) => { const R = o.size / 2 || 0.66; b.color('#3a3f48').cyl(0, 0.05, 0, 0.02, 0.3).cyl(0, -0.08, 0, 0.12, 0.14); for (let i = 0; i < 5; i++) b.as('look', (q) => q.color(WOOD).with(mul(rot('y', 72 * i), mul(move(R * 0.56, -0.03, 0), rot('x', 12))), (s) => s.rbox(0, 0, 0, R * 0.84, 0.012, 0.14, 0.005, 2))); b.zone('blades', (q) => q.cyl(0, -0.1, 0, R, 0.14, 30)); };
const acunit = (b, o) => b.with(scaleM(Math.pow((o?.btu || 12000) / 12000, 0.25)), (b) => { b.color('#e7eaee').rbox(0, 0, 0, 0.56, 0.4, 0.5, 0.02); b.color('#aab1bb'); for (let i = 0; i < 6; i++) b.box(0, 0.05 + 0.03 * i, 0.252, 0.5, 0.008, 0.006); b.zone('cold', (q) => q.box(0, 0.25, 0.31, 0.46, 0.12, 0.1)); b.zone('return', (q) => q.box(0, 0.04, 0.31, 0.46, 0.15, 0.1)); });
const minisplit = (b, o) => b.with(scaleM(Math.pow((o?.btu || 12000) / 12000, 0.25)), (b) => { b.color('#eef1f4').rbox(0, 0, 0, 0.85, 0.29, 0.2, 0.05); b.color('#9aa3ae').box(0, 0.015, 0.07, 0.74, 0.02, 0.08); b.zone('cold', (q) => q.box(0, -0.07, 0.07, 0.74, 0.07, 0.14)); b.zone('return', (q) => q.box(0, 0.3, 0, 0.74, 0.07, 0.16)); });

// ---------- big, odd, round ----------
const snowman = (b) => { b.color('#f3f7fb').ball(0, 0.42, 0, 0.5, 0.46, 0.5).ball(0, 1.08, 0, 0.36).ball(0, 1.58, 0, 0.25); b.color('#1d2026').cyl(0, 1.76, 0, 0.27, 0.03).cyl(0, 1.78, 0, 0.18, 0.26); b.color(ORG).rod([0, 1.58, 0.22], [0, 1.56, 0.46], 0.035, 0.005); b.color('#1d2026').ball(0.08, 1.66, 0.23, 0.026).ball(-0.08, 1.66, 0.23, 0.026); for (const y of [0.98, 1.1, 1.22]) b.ball(0, y, 0.35, 0.026); b.color('#5c3a22').rod([0.3, 1.15, 0], [0.85, 1.45, 0.05], 0.02).rod([-0.3, 1.15, 0], [-0.85, 1.4, 0.05], 0.02); b.color(RED).torus(0, 1.37, 0, 0.21, 0.05); };
const moai = (b) => b.mesh(once('moai', () => clay([{ a: [0, 1.5, 0], r: 1, s: [0.62, 1.5, 0.55], c: '#83837c', k: 0.2 }, { a: [0, 2.55, 0.1], r: 1, s: [0.6, 0.55, 0.5], c: '#83837c', k: 0.15 }, { a: [-0.42, 2.42, 0.42], b: [0.42, 2.42, 0.42], r: 0.13, c: '#8b8b84', k: 0.1 }, { a: [0, 2.35, 0.5], b: [0, 1.75, 0.72], r: 0.1, r2: 0.17, c: '#83837c', k: 0.08 }, { a: [-0.2, 1.42, 0.5], b: [0.2, 1.42, 0.5], r: 0.09, c: '#8b8b84', k: 0.06 }, { a: [0, 1.0, 0.42], r: 0.26, c: '#83837c', k: 0.12 }, ...[-1, 1].flatMap(s => [{ a: [0.62 * s, 2.45, 0], b: [0.64 * s, 1.65, 0.02], r: 0.1, c: '#7b7b74', k: 0.06 }, { a: [0.22 * s, 2.2, 0.55], r: 1, s: [0.14, 0.09, 0.12], c: '#5f5f59', k: 0.02, cut: true }])], { res: 96 })));
const donut = (b) => { b.with(mul(move(0, 1.0, 0), rot('x', 90)), (q) => { q.color('#c98b4f').torus(0, 0, 0, 0.68, 0.32, 48, 22); q.color('#e2729b').torus(0, 0.035, 0, 0.68, 0.318, 48, 22); let s = 11; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; q.as('look', (k) => { for (let i = 0; i < 70; i++) { const a = r() * 6.283, t = 0.5 + r() * 2.1, R = 0.68 + 0.33 * Math.cos(t), y = 0.04 + 0.325 * Math.sin(t), d = r() * 6.28; k.color([WHITE, YEL, '#59b7e8', '#8fd16b', '#f4f0a0'][i % 5]).rod([R * Math.cos(a) - 0.03 * Math.cos(d), y, R * Math.sin(a) - 0.03 * Math.sin(d)], [R * Math.cos(a) + 0.03 * Math.cos(d), y, R * Math.sin(a) + 0.03 * Math.sin(d)], 0.012, 0.012, 8); } }); }); };
const hotdog = (b) => b.mesh(once('hotdog', () => clay([{ a: [-0.75, 0.3, 0.12], b: [0.75, 0.3, 0.12], r: 0.2, c: '#d79a52', k: 0.08 }, { a: [-0.75, 0.3, -0.12], b: [0.75, 0.3, -0.12], r: 0.2, c: '#d79a52', k: 0.08 }, { a: [-0.95, 0.46, 0], b: [0.95, 0.46, 0], r: 0.135, c: '#a8402c', k: 0.02 }, ...Array.from({ length: 16 }, (_, i) => ({ a: [-0.8 + 0.1 * i, 0.595, i % 2 ? 0.06 : -0.06], b: [-0.7 + 0.1 * i, 0.595, i % 2 ? -0.06 : 0.06], r: 0.022, c: '#f2c62c', k: 0.01 }))], { res: 110 })));
const mug = (b, o) => { b.color(o.color || '#3f78b5').lathe(0, 0, 0, [[0.34, 0], [0.38, 0.04], [0.4, 0.9], [0.4, 0.95], [0.35, 0.95], [0.34, 0.82], [0, 0.82]], 36); b.with(mul(move(0.42, 0.5, 0), rot('x', 90)), (q) => q.torus(0, 0, 0, 0.22, 0.05, 28, 12)); b.color('#3b2314', 'glass').cyl(0, 0.825, 0, 0.345, 0.01, 32); b.zone('steam', (q) => q.cyl(0, 0.86, 0, 0.3, 0.06, 24)); };
const cone = (b) => { b.color(ORG).rbox(0, 0, 0, 0.36, 0.035, 0.36, 0.015).lathe(0, 0.03, 0, [[0.135, 0], [0.095, 0.2]], 24); b.color(WHITE).lathe(0, 0.03, 0, [[0.095, 0.2], [0.072, 0.32]], 24); b.color(ORG).lathe(0, 0.03, 0, [[0.072, 0.32], [0.025, 0.67], [0, 0.68]], 24); };
const pineapple = (b) => { b.color('#d99a2b').ball(0, 0.62, 0, 0.42, 0.62, 0.42, 28); b.as('look', (q) => { q.color('#a86d1c'); for (let i = 0; i < 9; i++) for (let j = 0; j < 14; j++) { const t = -1.2 + 0.3 * i, a = 6.283 * (j + (i % 2) / 2) / 14; q.ball(0.42 * Math.cos(t) * Math.cos(a), 0.62 + 0.62 * Math.sin(t), 0.42 * Math.cos(t) * Math.sin(a), 0.035, 0.035, 0.035, 8); } }); b.color(GREEN); for (let i = 0; i < 14; i++) { const a = i * 2.4, t = i / 14; b.rod([0.1 * Math.cos(a), 1.2, 0.1 * Math.sin(a)], [(0.34 - 0.26 * t) * Math.cos(a), 1.5 + 0.35 * t, (0.34 - 0.26 * t) * Math.sin(a)], 0.05, 0.008, 8); } };
const portapotty = (b, o) => { const W = 1.1, H = 2.2, t = 0.05; b.color('#2f6fb0').box(0, 0, 0, W + 0.1, 0.12, W + 0.1).box(0, 0.12, -W / 2 + t / 2, W, H - 0.12, t); for (const s of [-1, 1]) b.box(s * (W / 2 - t / 2), 0.12, 0, t, H - 0.12, W); b.color('#e8ecf0').hull([[W / 2 + 0.06, H], [0.3, H + 0.16], [-0.3, H + 0.16], [-W / 2 - 0.06, H]], () => W / 2 + 0.06); b.color('#d9dee3').box(0, 0.12, -0.28, W - 0.12, 0.5, 0.45); b.color(DK).cyl(0, 0.62, -0.26, 0.15, 0.02); if (o.vent !== false) b.color('#e8ecf0').cyl(0.4, 0.62, -0.42, 0.05, 1.95, 14); const door = (q) => q.color('#2a639d').box(W / 2 - 0.1, 0.14, 0.02, W - 0.2, 1.95, 0.04).color(WHITE, 'glow').box(W - 0.28, 1.1, 0.045, 0.08, 0.05, 0.01); b.color('#2f6fb0').box(-W / 2 + 0.06, 0.12, W / 2 - t / 2, 0.12, H - 0.12, t).box(W / 2 - 0.06, 0.12, W / 2 - t / 2, 0.12, H - 0.12, t); b.at(-W / 2 + 0.1, 0, W / 2 - 0.02, door, o.door === 'open' ? -100 : 0); b.zone('smell', (q) => q.box(0, 0.64, -0.26, 0.28, 0.08, 0.28)); };
const tent = (b, o) => { const W = 2.2, L = 2.4, H = 1.5; b.as('shell', (q) => { q.color('#d9782d').sheet([-W / 2, 0.02, L / 2], [-W / 2, 0.02, -L / 2], [0, H, -L / 2], [0, H, L / 2]).color('#e58a3c').sheet([W / 2, 0.02, -L / 2], [W / 2, 0.02, L / 2], [0, H, L / 2], [0, H, -L / 2]); q.color('#c96a22').sheet([W / 2, 0.02, -L / 2], [-W / 2, 0.02, -L / 2], [0, H, -L / 2], [0, H, -L / 2]); if (o.door !== 'open') q.sheet([-W / 2, 0.02, L / 2], [W / 2, 0.02, L / 2], [0, H, L / 2], [0, H, L / 2]); }); };
const igloo = (b) => { b.as('shell', (q) => { const R = 1.7; for (let i = 0; i < 8; i++) for (let j = 0; j < 24; j++) { const t0 = Math.PI / 2 * i / 8, t1 = Math.PI / 2 * (i + 1) / 8, a0 = 6.2832 * j / 24, a1 = 6.2832 * (j + 1) / 24, am = (a0 + a1) / 2; if (i < 3 && Math.abs(Math.atan2(Math.cos(am), Math.sin(am))) < 0.28) continue; const p = (t, a) => [R * Math.cos(t) * Math.cos(a), R * Math.sin(t), R * Math.cos(t) * Math.sin(a)]; q.color((i + j) % 2 ? '#e8f1f8' : '#d6e5f0').sheet(p(t0, a1), p(t0, a0), p(t1, a0), p(t1, a1)); } for (const s of [-1, 1]) q.color('#dbe8f2').sheet([0.5 * s, 0, 1.55], [0.5 * s, 0, 2.5], [0.4 * s, 0.85, 2.5], [0.4 * s, 0.85, 1.5]); q.sheet([-0.4, 0.85, 2.5], [0.4, 0.85, 2.5], [0.4, 0.85, 1.45], [-0.4, 0.85, 1.45]); }); };
const ufo = (b, o) => { if (o.thrust > 0) { b.zone('jet', (q) => q.cyl(0, 0.36, 0, 0.5, 0.22, 24)); b.zone('top', (q) => q.lathe(0, 0, 0, [[0.95, 1.5], [1.6, 1.4], [1.6, 1.6], [0.95, 1.72], [0.95, 1.5]], 30, 0.1)); b.as('look', (q) => q.color('#8fe9ff', 'glow').cyl(0, 0.585, 0, 0.46, 0.02, 24)); } b.color('#b9c1cb', 'metal').lathe(0, 0.6, 0, [[0.5, 0], [1.6, 0.28], [2.2, 0.5], [2.2, 0.56], [1.5, 0.82], [0.85, 0.95]], 40); b.color('#7fd6c2', 'glass').lathe(0, 1.5, 0, [[0.85, 0], [0.78, 0.35], [0.5, 0.65], [0, 0.78]], 30); for (let i = 0; i < 12; i++) { const a = 6.283 * i / 12; b.color(['#ffdf5a', '#ff7a7a', '#7ad0ff'][i % 3], 'glow').ball(2.12 * Math.cos(a), 1.13, 2.12 * Math.sin(a), 0.07); } for (let i = 0; i < 3; i++) { const a = 2.094 * i + 0.5; b.color(MID, 'metal').rod([0.9 * Math.cos(a), 0.75, 0.9 * Math.sin(a)], [1.3 * Math.cos(a), 0.03, 1.3 * Math.sin(a)], 0.05).cyl(1.3 * Math.cos(a), 0, 1.3 * Math.sin(a), 0.14, 0.03); } };
const coolingtower = (b, o) => { const H = o.height || 9, s = H / 9, pr = [[3.6, 0.7], [3.0, 2.2], [2.45, 4.2], [2.2, 6.0], [2.25, 7.4], [2.45, 9.0]].map(p => [p[0] * s, p[1] * s]); b.color('#c9c7c0').lathe(0, 0, 0, [...pr, ...[...pr].reverse().map(([r, y]) => [r - 0.12 * s, y]), pr[0]], 48, 0.12 * s); for (let i = 0; i < 20; i++) { const a = 6.283 * i / 20, c = Math.cos(a), q = Math.sin(a); b.rod([3.85 * s * c, 0, 3.85 * s * q], [3.56 * s * c, 0.74 * s, 3.56 * s * q], 0.06 * s); } b.zone('warm', (q) => q.cyl(0, 0.8 * s, 0, 3.2 * s, 0.4 * s, 36)); };
const column = (b) => { b.color('#e4dfd2').box(0, 0, 0, 1.1, 0.18, 1.1).lathe(0, 0.18, 0, [[0.5, 0], [0.5, 0.12], [0.42, 0.2], [0.36, 3.3], [0.46, 3.45], [0.5, 3.55]], 30).box(0, 3.73, 0, 1.1, 0.17, 1.1); };
const bowling = (b) => { b.color('#283a86', 'metal').ball(0, 0.109, 0.6, 0.109, 0.109, 0.109, 30); for (const [x, z] of [[0, 0], [-0.15, -0.26], [0.15, -0.26], [-0.3, -0.52], [0, -0.52], [0.3, -0.52]]) b.color(WHITE).lathe(x, 0, z, [[0.028, 0], [0.045, 0.05], [0.06, 0.12], [0.045, 0.2], [0.024, 0.26], [0.032, 0.33], [0.024, 0.37], [0, 0.381]], 18).color(RED).lathe(x, 0, z, [[0.0262, 0.262], [0.029, 0.285], [0.0262, 0.285]], 18); };
const cactus = (b) => b.mesh(once('cactus', () => clay([{ a: [0, 0, 0], b: [0, 2.2, 0], r: 0.2, r2: 0.17, c: '#3f8a4c', k: 0.05 }, { a: [0.1, 1.0, 0], b: [0.55, 1.05, 0], r: 0.12, c: '#3f8a4c', k: 0.06 }, { a: [0.55, 1.05, 0], b: [0.57, 1.65, 0], r: 0.12, r2: 0.1, c: '#459553', k: 0.06 }, { a: [-0.1, 0.8, 0], b: [-0.5, 0.82, 0], r: 0.11, c: '#3f8a4c', k: 0.06 }, { a: [-0.5, 0.82, 0], b: [-0.52, 1.3, 0], r: 0.11, r2: 0.09, c: '#459553', k: 0.06 }], { res: 84 })));
const shelfcart = (b) => { b.as('porous', (q) => { q.color('#b4bcc6', 'metal'); for (const s of [-1, 1]) q.box(0.28 * s, 0.42, 0, 0.02, 0.5, 0.9); q.box(0, 0.4, 0, 0.56, 0.02, 0.9).box(0, 0.42, 0.45, 0.56, 0.42, 0.02).box(0, 0.42, -0.45, 0.56, 0.5, 0.02); }, { k: 2 }); b.color(CHROME, 'metal').rod([-0.3, 1.0, -0.55], [0.3, 1.0, -0.55], 0.015); for (const s of [-1, 1]) { b.rod([0.27 * s, 0.1, -0.42], [0.27 * s, 1.0, -0.55], 0.012).rod([0.24 * s, 0.1, 0.42], [0.27 * s, 0.42, -0.4], 0.012).rod([0.27 * s, 0.12, -0.42], [0.24 * s, 0.12, 0.42], 0.012); for (const z of [-0.42, 0.42]) wheel(b, 0.25 * s, 0.06, z, 0.06, 0.03); } b.color(RED).rbox(0, 0.97, -0.55, 0.3, 0.05, 0.04, 0.015); };
const trampoline = (b) => { b.color('#22262d').as('porous', (q) => q.cyl(0, 0.86, 0, 1.6, 0.03, 40), { k: 25 }); b.color('#2d62ad').torus(0, 0.88, 0, 1.72, 0.06, 44, 10); for (let i = 0; i < 6; i++) { const a = 6.283 * i / 6; b.color(CHROME, 'metal').rod([1.7 * Math.cos(a), 0, 1.7 * Math.sin(a)], [1.7 * Math.cos(a), 0.88, 1.7 * Math.sin(a)], 0.025); } };
const grillbbq = (b, o) => { b.color('#22252b', 'metal').with(move(0, 0.75, 0), (q) => { q.as('shell', (s) => s.lathe(0, 0, 0, [[0.06, -0.24], [0.2, -0.2], [0.29, 0]], 28, 0)); if (o.lid !== 'off') q.with(mul(move(0, 0.0, -0.29), rot('x', o.lid === 'open' ? -75 : 0)), (w) => w.as('shell', (s) => s.lathe(0, 0.01, 0.29, [[0.29, 0], [0.22, 0.17], [0.0, 0.24]], 28, 0))); }); for (let i = 0; i < 3; i++) { const a = 2.094 * i + 0.5; b.color(CHROME, 'metal').rod([0.14 * Math.cos(a), 0.56, 0.14 * Math.sin(a)], [0.3 * Math.cos(a), 0, 0.3 * Math.sin(a)], 0.013); } b.as('look', (q) => q.color('#ff6a22', 'glow').cyl(0, 0.62, 0, 0.18, 0.03, 20)); b.zone('flame', (q) => q.cyl(0, 0.66, 0, 0.2, 0.1, 20)); };
const cake = (b, o) => { const n = o.candles || 10, R = 0.15; b.color(WHITE).cyl(0, 0, 0, R + 0.03, 0.01, 32); b.color('#e68aa8').cyl(0, 0.01, 0, R, 0.09, 36); b.color('#fff4ea').lathe(0, 0.1, 0, [[R + 0.003, -0.025], [R + 0.004, 0.0], [R - 0.01, 0.012], [0, 0.012]], 36); const pts = []; for (let i = 0; i < n; i++) { const r = R * 0.86 * Math.sqrt((i + 0.5) / n), a = i * 2.39996; pts.push([r * Math.cos(a), r * Math.sin(a)]); } b.as('look', (q) => { for (const [x, z] of pts) { q.color(BLUE).cyl(x, 0.11, z, 0.004, 0.06, 8); q.color('#ffc23d', 'glow').lathe(x, 0.172, z, [[0.002, 0], [0.006, 0.008], [0, 0.026]], 8); } }); b.zone('flame', (q) => q.cyl(0, 0.17, 0, Math.max(0.03, R * 0.9 * Math.min(1, Math.sqrt(n / 12))), 0.03, 24)); };
const block = (b, o) => { b.color(o.color || '#aab2bd'); const { w = 1, h = 1, d = 1 } = o; if (o.shape === 'ball') b.ball(0, h / 2, 0, w / 2, h / 2, d / 2); else if (o.shape === 'cylinder') b.with(scaleM(w, 1, d), (q) => q.cyl(0, 0, 0, 0.5, h, 36)); else if (o.shape === 'cone') b.with(scaleM(w, 1, d), (q) => q.lathe(0, 0, 0, [[0.5, 0], [0, h]], 36)); else if (o.shape === 'wedge') b.hull([[-d / 2, 0], [d / 2, 0], [-d / 2, h]], () => w / 2); else b.box(0, 0, 0, w, h, d); };

// ---------- catalog ----------
// t(label, group, make, { opts, heat, air, seat })
const N = (label, def, min, max, step = 0.1, unit = '') => ({ label, kind: 'num', def, min, max, step, unit });
const P = (label, def, options) => ({ label, kind: 'pick', def, options });
const B = (label, def) => ({ label, kind: 'bool', def });
const COL = (def, label = 'Color') => ({ label, kind: 'color', def });
const L = (o) => ({ ...o, look: true }); // only changes how it looks, not the air
const speed = (lo, mid, hi) => ({ setting: P('Speed', 'high', ['off', 'low', 'medium', 'high']), _speeds: { off: 0, low: lo, medium: mid, high: hi } });
const fanAir = (area, dir = [0, 0, 1]) => (o, T) => { const v = T.opts._speeds[o.setting] ?? 3; return v > 0 ? [{ zone: 'blades', fan: true, push: dir, speed: v, area: typeof area === 'function' ? area(o) : area }] : []; };

export const THINGS = {
  // vehicles
  semi: { label: 'Semi truck', group: 'Vehicles', make: semi, opts: { trailer: B('53 ft trailer', true), skirts: B('Side skirts', false), color: COL('#b92f2b') } },
  pickup: { label: 'Pickup truck', group: 'Vehicles', make: pickup, opts: { tailgate: P('Tailgate', 'up', ['up', 'down', 'off']), cover: B('Bed cover', false), hollow: B('Real cabin (air inside)', false), windows: P('Windows open', 'none', ['none', 'driver', 'front', 'rear', 'cross', 'all']), cabin: N('Cabin air at the start', 21, -20, 80, 1, '°C'), color: COL('#c9ced4') }, start: (o) => (o.hollow && o.cabin !== 21 ? [{ zone: 'cabin', temp: o.cabin }] : []) },
  car: { label: 'Car', group: 'Vehicles', make: carBody, opts: { color: COL('#b23a32') } },
  bus: { label: 'School bus', group: 'Vehicles', make: bus },
  plane: { label: 'Small plane', group: 'Vehicles', make: plane },
  rocket: { label: 'Rocket', group: 'Vehicles', make: rocket },
  // thin fabric sits about halfway between the air inside (100) and outside (20)
  balloon: { label: 'Hot air balloon', group: 'Vehicles', make: balloon, opts: { air: N('Air inside', 100, 20, 120, 5, '°C'), keep: B('Keep that air hot', true), burner: B('Burner on', false), paint: L(P('Colors', 0, [0, 1, 2])) }, heat: { temp: 60 }, start: (o) => [{ zone: 'hot', temp: o.air }], air: (o) => [...(o.keep ? [{ zone: 'hot', hold: o.air }] : []), ...(o.burner ? [{ zone: 'flame', watts: 150000, push: [0, 1, 0], speed: 3 }] : [])] },
  ufo: { label: 'Flying saucer', group: 'Vehicles', make: ufo, opts: { thrust: N('Downwash', 0, 0, 25, 1, 'm/s') }, air: (o) => (o.thrust > 0 ? [{ zone: 'jet', vent: 'out', push: [0, -1, 0], speed: o.thrust, area: 0.785 }, { zone: 'top', vent: 'in', push: [0, -1, 0] }] : []) },
  cart: { label: 'Shopping cart', group: 'Vehicles', make: shelfcart },
  // animals and people
  person: { label: 'Person', group: 'People and animals', make: person, opts: { pose: P('Pose', 'stand', ['stand', 'arms', 'sit', 'lie']), shirt: L(P('Shirt', 0, [0, 1, 2, 3, 4, 5])), top: COL('', 'Shirt color'), pants: COL('', 'Pants'), skin: COL('', 'Skin'), hair: L(P('Hair', 'none', ['none', 'short', 'long', 'bun', 'curly'])), hairColor: COL('', 'Hair color'), hat: L(P('Hat', 'none', ['none', 'cap', 'cowboy', 'party', 'beanie', 'top', 'chef', 'hard', 'santa'])), hatColor: COL('', 'Hat color') }, lap: (o) => (o.pose === 'sit' ? 0.46 : 0), heat: { watts: 75, radiant: 0.45 } }, // lap: sitting, the feet are at 0 and the seat is this high
  dog: { label: 'Dog', group: 'People and animals', make: beast('dog'), heat: { watts: 40, radiant: 0.45 } },
  cow: { label: 'Cow', group: 'People and animals', make: beast('cow'), heat: { watts: 900, radiant: 0.45 } },
  trex: { label: 'T. rex', group: 'People and animals', make: beast('trex') },
  elephant: { label: 'Elephant', group: 'People and animals', make: beast('elephant'), heat: { watts: 2300, radiant: 0.45 } },
  giraffe: { label: 'Giraffe', group: 'People and animals', make: beast('giraffe'), heat: { watts: 1000, radiant: 0.45 } },
  shark: { label: 'Shark', group: 'People and animals', make: beast('shark') },
  penguin: { label: 'Penguin', group: 'People and animals', make: beast('penguin'), heat: { watts: 45, radiant: 0.4 } },
  chicken: { label: 'Chicken', group: 'People and animals', make: beast('chicken'), heat: { watts: 8, radiant: 0.4 } },
  octopus: { label: 'Octopus', group: 'People and animals', make: beast('octopus') },
  duck: { label: 'Rubber duck', group: 'People and animals', make: beast('duck') },
  // home
  couch: { label: 'Couch', group: 'Home', make: couch, opts: { color: COL('#4d6f8f') }, seat: 0.5 },
  bed: { label: 'Bed', group: 'Home', make: bed, opts: { size: P('Size', 'queen', ['twin', 'queen', 'king']), blanket: B('Blanket', true) }, seat: 0.57 },
  desk: { label: 'Desk', group: 'Home', make: desk, seat: 0.75 },
  table: { label: 'Table', group: 'Home', make: table, seat: 0.76 },
  chair: { label: 'Chair', group: 'Home', make: chair, seat: 0.46 },
  officechair: { label: 'Office chair', group: 'Home', make: officechair, seat: 0.5 },
  bookshelf: { label: 'Bookshelf', group: 'Home', make: bookshelf },
  tv: { label: 'TV', group: 'Home', make: tvset, heat: { watts: 120, radiant: 0.4 } },
  piano: { label: 'Piano', group: 'Home', make: piano },
  fridge: { label: 'Fridge', group: 'Home', make: fridge, opts: { door: P('Door', 'closed', ['closed', 'open']), on: B('Running', true) }, air: (o) => (o.on ? [{ zone: 'cold', watts: o.door === 'open' ? -250 : -60 }, { zone: 'coil', watts: o.door === 'open' ? 380 : 100 }] : []), start: (o) => [{ zone: 'cold', temp: 4 }] },
  stove: { label: 'Stove', group: 'Home', make: stove, opts: { on: B('Burners on', true), watts: N('Power', 5000, 0, 12000, 250, 'W') }, air: (o) => (o.on ? [{ zone: 'burner', watts: o.watts * 0.7 }] : []) },
  pot: { label: 'Boiling pot', group: 'Home', make: pot, air: () => [{ zone: 'steam', watts: 500, smoke: 1 }] },
  bathtub: { label: 'Bathtub', group: 'Home', make: bathtub, heat: { temp: 38 } },
  toilet: { label: 'Toilet', group: 'Home', make: toilet, opts: { lid: P('Lid', 'up', ['up', 'down']), flush: B('Flushing', true) }, air: (o) => (o.flush ? [{ zone: 'flush', fan: true, push: [0, 1, 0], speed: 1.6, area: 0.018, smoke: 1, from: 0.5, until: 5 }] : []) },
  radiator: { label: 'Radiator', group: 'Heating and cooling', make: radiator, heat: { temp: 60 } },
  radcover: { label: 'Radiator cover', group: 'Heating and cooling', make: radcover, opts: { top: P('Top', 'solid', ['solid', 'holes', 'open']) } },
  heater: { label: 'Space heater', group: 'Heating and cooling', make: heater, opts: { watts: N('Power', 1500, 0, 1500, 50, 'W') }, air: (o) => [{ zone: 'blow', vent: 'out', push: [0, 0, 1], speed: 2.2, area: 0.017, watts: o.watts }, { zone: 'return', vent: 'in', push: [0, 0, 1] }] },
  fireplace: { label: 'Fireplace', group: 'Heating and cooling', make: fireplace, opts: { on: B('Lit', true), watts: N('Heat into the room', 4000, 0, 12000, 250, 'W') }, air: (o) => (o.on ? [{ zone: 'flame', watts: o.watts * 0.6 }] : []) },
  boxfan: { label: 'Box fan', group: 'Heating and cooling', make: boxfan, opts: speed(2, 2.8, 3.5), air: fanAir(0.181) },
  pedfan: { label: 'Pedestal fan', group: 'Heating and cooling', make: pedfan, opts: { ...speed(2, 2.6, 3.2), height: N('Height', 1.2, 0.5, 1.8, 0.05, 'm'), tilt: N('Tilt up', 0, -40, 60, 5, '°') }, air: (o, T) => { const a = (o.tilt || 0) * Math.PI / 180; return fanAir(0.1385, [0, Math.sin(a), Math.cos(a)])(o, T); } },
  deskfan: { label: 'Desk fan', group: 'Heating and cooling', make: deskfan, opts: { ...speed(1.4, 1.9, 2.4), tilt: N('Tilt up', 0, -40, 60, 5, '°') }, air: (o, T) => { const a = (o.tilt || 0) * Math.PI / 180; return fanAir(0.0532, [0, Math.sin(a), Math.cos(a)])(o, T); } },
  ceilfan: { label: 'Ceiling fan', group: 'Heating and cooling', make: ceilfan, hang: true, opts: { ...speed(0.8, 1.4, 1.9), size: N('Size', 1.32, 0.7, 2.4, 0.05, 'm'), blow: P('Blows', 'down', ['down', 'up']) }, air: (o, T) => fanAir((q) => Math.PI * q.size * q.size / 4, [0, o.blow === 'up' ? 1 : -1, 0])(o, T) },
  windowac: { label: 'Window AC', group: 'Heating and cooling', make: acunit, opts: { btu: N('Cooling', 8000, 2000, 24000, 500, 'BTU/h') }, air: (o) => [{ zone: 'cold', vent: 'out', push: [0, 0.17, 0.985], speed: 3, area: 0.055 * Math.sqrt(o.btu / 12000), watts: -o.btu * 0.293 * 0.7, dry: 0.3 }, { zone: 'return', vent: 'in', push: [0, 0, -1] }] },
  minisplit: { label: 'Mini-split AC', group: 'Heating and cooling', make: minisplit, opts: { btu: N('Cooling', 12000, 4000, 36000, 1000, 'BTU/h') }, air: (o) => [{ zone: 'cold', vent: 'out', push: [0, -0.5, 0.866], speed: 4 * Math.pow(o.btu / 12000, 0.3), area: 0.041 * Math.sqrt(o.btu / 12000), watts: -o.btu * 0.293 * 0.75, dry: 0.25 }, { zone: 'return', vent: 'in', push: [0, -1, 0] }] },
  pctower: { label: 'Gaming PC', group: 'Heating and cooling', make: pctower, opts: { watts: N('Power', 500, 50, 1000, 25, 'W') }, air: (o) => [{ zone: 'exhaust', vent: 'out', push: [0, 0, -1], speed: 2, area: 0.021, watts: o.watts }, { zone: 'intake', vent: 'in', push: [0, 0, -1] }] },
  monitor: { label: 'Monitor', group: 'Home', make: monitor, heat: { watts: 40, radiant: 0.4 } },
  // fire and steam
  campfire: { label: 'Campfire', group: 'Fire, smoke, steam', make: campfire, opts: { on: B('Lit', true), watts: N('Heat into the air', 20000, 1000, 60000, 1000, 'W') }, air: (o) => (o.on ? [{ zone: 'flame', watts: o.watts, smoke: 1 }] : []) },
  bbq: { label: 'BBQ grill', group: 'Fire, smoke, steam', make: grillbbq, opts: { lid: P('Lid', 'off', ['off', 'open', 'closed']), watts: N('Heat', 4000, 500, 12000, 250, 'W') }, air: (o) => [{ zone: 'flame', watts: o.watts, smoke: 1 }] },
  cake: { label: 'Birthday cake', group: 'Fire, smoke, steam', make: cake, opts: { candles: N('Candles', 10, 1, 120, 1) }, air: (o) => [{ zone: 'flame', watts: o.candles * 60, smoke: 0.2 }] },
  hottub: { label: 'Hot tub', group: 'Fire, smoke, steam', make: hottub, air: () => [{ zone: 'steam', hold: 38, smoke: 1 }], heat: { temp: 30 } },
  mug: { label: 'Giant coffee mug', group: 'Fire, smoke, steam', make: mug, opts: { temp: N('Coffee', 85, 20, 100, 5, '°C'), color: COL('#3f78b5') }, air: (o) => [{ zone: 'steam', hold: o.temp, smoke: 1 }] },
  coolingtower: { label: 'Cooling tower', group: 'Fire, smoke, steam', make: coolingtower, opts: { height: N('Height', 9, 2, 150, 1, 'm'), warm: N('Air off the water', 40, 20, 60, 1, '°C') }, air: (o) => [{ zone: 'warm', hold: o.warm, smoke: 1 }] },
  // trees and outdoors
  xmastree: { label: 'Christmas tree', group: 'Outdoors', make: xmastree, opts: { height: N('Height', 2.1, 0.5, 6, 0.1, 'm') } },
  tree: { label: 'Tree', group: 'Outdoors', make: tree, opts: { height: N('Height', 5, 1.5, 20, 0.5, 'm') } },
  cactus: { label: 'Cactus', group: 'Outdoors', make: cactus },
  tent: { label: 'Tent', group: 'Outdoors', make: tent, opts: { door: P('Door', 'closed', ['closed', 'open']) } },
  igloo: { label: 'Igloo', group: 'Outdoors', make: igloo },
  trampoline: { label: 'Trampoline', group: 'Outdoors', make: trampoline },
  portapotty: { label: 'Porta-potty', group: 'Outdoors', make: portapotty, opts: { door: P('Door', 'closed', ['closed', 'open']), vent: B('Vent pipe', true) }, air: () => [{ zone: 'smell', smoke: 1 }] },
  // odd
  snowman: { label: 'Snowman', group: 'Odds and ends', make: snowman, heat: { temp: 0 } },
  moai: { label: 'Stone head', group: 'Odds and ends', make: moai },
  donut: { label: 'Giant donut', group: 'Odds and ends', make: donut },
  hotdog: { label: 'Giant hot dog', group: 'Odds and ends', make: hotdog },
  pineapple: { label: 'Giant pineapple', group: 'Odds and ends', make: pineapple },
  cone: { label: 'Traffic cone', group: 'Odds and ends', make: cone },
  bowling: { label: 'Bowling ball and pins', group: 'Odds and ends', make: bowling },
  column: { label: 'Greek column', group: 'Odds and ends', make: column },
  block: { label: 'Plain shape', group: 'Odds and ends', make: block, opts: { shape: P('Shape', 'box', ['box', 'ball', 'cylinder', 'cone', 'wedge']), w: N('Width', 1, 0.05, 20, 0.05, 'm'), h: N('Height', 1, 0.05, 20, 0.05, 'm'), d: N('Depth', 1, 0.05, 20, 0.05, 'm'), color: COL('#aab2bd') } },
};

export function optionsOf(type, given = {}) {
  const T = THINGS[type], o = {}; for (const [k, d] of Object.entries(T?.opts || {})) { if (k[0] === '_') continue; let v = given[k]; if (v === undefined || v === null || v === '') v = d.def; else if (d.kind === 'num') { v = +v; v = Number.isFinite(v) ? Math.max(d.min, Math.min(d.max, v)) : d.def; } else if (d.kind === 'bool') v = v === true || v === 'true'; else if (d.kind === 'pick') { const hit = d.options.find(q => String(q) === String(v)); v = hit === undefined ? (k === 'windows' ? String(v) : d.def) : hit; } else v = /^#[0-9a-f]{6}$/i.test(v) ? v : d.def; o[k] = v; }
  return o;
}
const built = new Map();
export function buildThing(type, given) {
  const T = THINGS[type]; if (!T) throw new Error(`no thing called ${type}`); const o = optionsOf(type, given), key = type + JSON.stringify(o);
  if (!built.has(key)) { const b = new Builder(); T.make(b, o); const m = b.done(); let bx = bounds(m); if (!T.hang && Math.abs(bx.lo[1]) > 1e-3) { for (let v = 1; v < m.pos.length; v += 3) m.pos[v] -= bx.lo[1]; bx = bounds(m); } m.box = bx; built.set(key, m); if (built.size > 200) built.delete(built.keys().next().value); }
  return { mesh: built.get(key), o, T };
}
// a thing's name in the middle of a sentence: "window AC", "Christmas tree", "T. rex"
export const plainName = (label) => (/^(Christmas|Greek|Apollo|British|Buddhist|Cassini|Chandra|Chilean|Day of|Easter|El |French|Gemini|Global|Halloween|Hubble|James|Japanese|Juno|La |Mark |Mars|Mercury|Mexican|Mir |Mrs|North|Rubik|Santa|Saturn|Skylab|Viking|Voyager|Phillips)/.test(label) ? label : label.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase()));
