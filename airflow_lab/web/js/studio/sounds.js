// Short sound effects, worked out with a few oscillators and some noise, so nothing has to be
// downloaded and there is no license to worry about. They go into any AudioContext: the one of
// the video (movie.js) or a live one, to listen first.

let hiss = new WeakMap(); // one second of noise per context
function noise(ctx) { let b = hiss.get(ctx); if (!b) { b = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate); const d = b.getChannelData(0); let s = 11; for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = s / 1073741823.5 - 1; } hiss.set(ctx, b); } const n = ctx.createBufferSource(); n.buffer = b; n.loop = true; return n; }
const env = (p, points) => { points.forEach(([t, v], i) => (i ? p.linearRampToValueAtTime(v, t) : p.setValueAtTime(v, t))); };
function tone(ctx, out, { f, t, d, g = 0.2, type = 'sine', to = null, cut = null, attack = 0.008, wobble = null }) {
  const o = ctx.createOscillator(), a = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (to) o.frequency.exponentialRampToValueAtTime(to, t + d); env(a.gain, [[t, 0], [t + attack, g], [t + d * 0.6, g * 0.7], [t + d, 0]]); let last = o; if (cut) { const l = ctx.createBiquadFilter(); l.type = 'lowpass'; env(l.frequency, cut.map(([u, v]) => [t + u, v])); last.connect(l); last = l; }
  if (wobble) { const v = ctx.createOscillator(), k = ctx.createGain(); v.frequency.value = wobble[0]; env(k.gain, [[t, 0], [t + d * 0.3, wobble[1]], [t + d, wobble[1]]]); v.connect(k).connect(o.frequency); v.start(t); v.stop(t + d); } last.connect(a).connect(out); o.start(t); o.stop(t + d + 0.02);
}
function rush(ctx, out, { t, d, g = 0.3, type = 'bandpass', f, q = 1, shape }) { const n = noise(ctx), b = ctx.createBiquadFilter(), a = ctx.createGain(); b.type = type; b.Q.value = q; env(b.frequency, f.map(([u, v]) => [t + u, v])); env(a.gain, (shape || [[0, 0], [d * 0.35, 1], [d, 0]]).map(([u, v]) => [t + u, v * g])); n.connect(b).connect(a).connect(out); n.start(t, (t * 0.37) % 0.9); n.stop(t + d + 0.02); }

// name -> play it at time t. lead: how long before the moment it has to begin (a drum roll)
export const EFFECTS = {
  whoosh: { play: (c, o, t) => rush(c, o, { t, d: 0.7, g: 0.8, q: 0.8, f: [[0, 250], [0.3, 2600], [0.7, 350]] }) },
  riser: { play: (c, o, t) => { tone(c, o, { f: 130, to: 620, t, d: 1.3, g: 0.12, type: 'sawtooth', attack: 0.9, cut: [[0, 300], [1.2, 2400], [1.3, 200]] }); rush(c, o, { t, d: 1.3, g: 0.25, q: 0.6, f: [[0, 400], [1.25, 5000], [1.3, 500]], shape: [[0, 0], [1.2, 1], [1.3, 0]] }); } },
  click: { play: (c, o, t) => { rush(c, o, { t, d: 0.03, g: 0.5, type: 'highpass', f: [[0, 2000], [0.03, 2000]], shape: [[0, 1], [0.03, 0]] }); tone(c, o, { f: 1700, t, d: 0.05, g: 0.18, attack: 0.001 }); } },
  pop: { play: (c, o, t) => tone(c, o, { f: 340, to: 920, t, d: 0.085, g: 0.3, attack: 0.004 }) },
  tick: { play: (c, o, t) => rush(c, o, { t, d: 0.02, g: 0.16, f: [[0, 3800], [0.02, 3000]], q: 3, shape: [[0, 1], [0.02, 0]] }) },
  chime: { play: (c, o, t) => { for (const [f, at, v] of [[659.3, 0, 0.22], [987.8, 0.11, 0.2], [1318.5, 0.11, 0.07]]) { const s = c.createOscillator(), g = c.createGain(), u = t + at; s.frequency.value = f; g.gain.setValueAtTime(0, u); g.gain.linearRampToValueAtTime(v, u + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, u + 1.1); s.connect(g).connect(o); s.start(u); s.stop(u + 1.2); } } },
  tada: { play: (c, o, t) => { for (const f of [261.6, 329.6, 392, 523.3]) { tone(c, o, { f, t, d: 0.15, g: 0.085, type: 'sawtooth', cut: [[0, 900], [0.05, 2600], [0.15, 900]] }); tone(c, o, { f, t: t + 0.19, d: 0.95, g: 0.1, type: 'sawtooth', cut: [[0, 900], [0.08, 3200], [0.95, 700]], wobble: [5.5, 3] }); } } },
  drum: { lead: 1.5, play: (c, o, t) => { for (let i = 0; i < 40; i++) { const u = t + 1.5 * i / 40; rush(c, o, { t: u, d: 0.05, g: 0.1 + 0.4 * (i / 40) ** 1.6, f: [[0, 900], [0.05, 500]], q: 0.7, shape: [[0, 1], [0.05, 0]] }); } rush(c, o, { t: t + 1.5, d: 1.4, g: 0.5, type: 'highpass', f: [[0, 3500], [1.4, 6500]], shape: [[0, 1], [0.15, 0.5], [1.4, 0]] }); tone(c, o, { f: 110, to: 45, t: t + 1.5, d: 0.35, g: 0.5, attack: 0.003 }); } },
  sad: { play: (c, o, t) => [[233.1, 0, 0.3], [220, 0.34, 0.3], [207.7, 0.68, 0.3], [196, 1.02, 1.05]].forEach(([f, at, d], i) => tone(c, o, { f, to: i === 3 ? f * 0.93 : null, t: t + at, d, g: 0.2, type: 'sawtooth', attack: 0.03, cut: [[0, 350], [d * 0.3, 1500], [d * 0.6, 600], [d, 350]], wobble: i === 3 ? [6, 7] : null })) },
  boing: { play: (c, o, t) => { tone(c, o, { f: 150, to: 320, t, d: 0.75, g: 0.34, attack: 0.004, wobble: [17, 55] }); } },
};
// list: [{ name, at (the moment it is for), gain }]. Sounds that would begin before the start begin at the start.
export function addEffects(ctx, out, list, seconds) { for (const { name, at, gain = 1 } of list) { const e = EFFECTS[name]; if (!e || at >= seconds) continue; const g = ctx.createGain(); g.gain.value = gain; g.connect(out); e.play(ctx, g, Math.max(0, at - (e.lead || 0))); } }
// What a clip asks for, and when. base: the settings from before clips had sounds of their own.
export function effectsOf(s, base = {}) {
  const q = s.sound || {}, lead = s.intro?.for || 0, end = lead + s.time.clip, out = [], result = q.result || (base.chime ? 'chime' : 'none'); if (q.start && q.start !== 'none') out.push({ name: q.start, at: Math.max(0, lead - (q.start === 'whoosh' ? 0.25 : 0)) }); if (result !== 'none' && s.time.hold > 0) out.push({ name: result, at: end + (EFFECTS[result].lead ? 0 : 0.15) });
  if (q.pop) { for (const b of s.beats || []) out.push({ name: 'pop', at: lead + b.at }); for (const p of s.stickers || []) if (p.at > 0) out.push({ name: 'pop', at: lead + p.at }); if (s.intro) out.push({ name: 'pop', at: 0.06 }); if (s.ending) out.push({ name: 'pop', at: end + s.time.hold }); if (s.comment) out.push({ name: 'pop', at: lead + 0.02 }); } if (q.tick) for (let t = 0.5; t < s.time.clip - 0.2; t += 0.5) out.push({ name: 'tick', at: lead + t, gain: Math.round(2 * t) % 2 ? 1 : 0.6 }); return out;
}
let live = null;
export function listen(name) { live ||= new AudioContext(); live.resume?.(); addEffects(live, live.destination, [{ name, at: live.currentTime + 0.06 + (EFFECTS[name]?.lead || 0) }], Infinity); }
