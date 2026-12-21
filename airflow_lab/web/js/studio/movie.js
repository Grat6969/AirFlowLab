// Turns a loaded Director into an .mp4 that TikTok, Reels and Shorts take as it
// is: H.264 + AAC, 30 or 60 frames a second, index at the front. Frames are made
// one by one and never depend on how fast the screen refreshes, so a slow
// computer gives the same video, only later.

import { Muxer, ArrayBufferTarget } from '../vendor/mp4-muxer.mjs';
import { addEffects } from './sounds.js';

// best first; the plain names are what the video page shows
const VIDEO = [
  { mux: 'avc', name: 'H.264', codec: (big) => (big ? 'avc1.64002a' : 'avc1.640028') }, { mux: 'avc', name: 'H.264', codec: (big) => (big ? 'avc1.4d002a' : 'avc1.4d0028') }, { mux: 'avc', name: 'H.264', codec: (big) => (big ? 'avc1.42002a' : 'avc1.420028') },
  { mux: 'hevc', name: 'HEVC', codec: () => 'hvc1.1.6.L123.B0' }, { mux: 'av1', name: 'AV1', codec: () => 'av01.0.09M.08' }, { mux: 'vp9', name: 'VP9', codec: () => 'vp09.00.41.08' },
];
export const bitrateFor = (w, h, fps) => Math.round(Math.min(24e6, 12e6 * (w * h) / (1080 * 1920) * (fps > 40 ? 1.5 : 1)));

// Encode a few frames for real: some drivers say yes to a format and then fail.
async function works(cfg, makeCanvas) {
  let ok = false, bad = null; const c = makeCanvas(cfg.width, cfg.height), x = c.getContext('2d');
  const enc = new VideoEncoder({ output: (chunk, meta) => { if (meta?.decoderConfig) ok = true; }, error: (e) => { bad = e; } });
  try { enc.configure(cfg); for (let k = 0; k < 3; k++) { x.fillStyle = `hsl(${k * 90} 60% 50%)`; x.fillRect(0, 0, cfg.width, cfg.height); const f = new VideoFrame(c, { timestamp: k * 33333, duration: 33333 }); enc.encode(f, { keyFrame: k === 0 }); f.close(); } await Promise.race([enc.flush(), new Promise((_, no) => setTimeout(() => no(new Error('slow')), 8000))]); } catch (e) { bad = e; }
  try { enc.close(); } catch { /* already closed */ } return ok && !bad;
}
const picked = new Map();
export async function pickVideo(w, h, fps, makeCanvas) {
  if (!('VideoEncoder' in globalThis)) throw new Error('This window cannot make videos. Update Microsoft Edge.');
  const key = `${w}x${h}@${fps}`; if (picked.has(key)) return picked.get(key);
  for (const v of VIDEO) for (const hw of ['prefer-hardware', 'no-preference', 'prefer-software']) {
    const cfg = { codec: v.codec(fps > 32 || w * h > 1080 * 1920), width: w, height: h, framerate: fps, bitrate: bitrateFor(w, h, fps), latencyMode: 'quality', hardwareAcceleration: hw, ...(v.mux === 'avc' ? { avc: { format: 'avc' } } : v.mux === 'hevc' ? { hevc: { format: 'hevc' } } : {}) };
    let sup = false; try { sup = (await VideoEncoder.isConfigSupported(cfg)).supported; } catch { /* not this one */ } if (!sup || !(await works(cfg, makeCanvas))) continue;
    const r = { cfg, mux: v.mux, name: v.name, hardware: hw === 'prefer-hardware' }; picked.set(key, r); return r;
  }
  throw new Error('No video format works in this window. Update Microsoft Edge and your graphics driver.');
}
export async function pickAudio() {
  if (!('AudioEncoder' in globalThis)) return null;
  for (const [mux, codec, name] of [['aac', 'mp4a.40.2', 'AAC'], ['opus', 'opus', 'Opus']]) { const cfg = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 192000 }; try { if ((await AudioEncoder.isConfigSupported(cfg)).supported) return { cfg, mux, name }; } catch { /* next */ } }
  return null;
}

// ---------- sound ----------
// tracks: [{ buffer: AudioBuffer, gain, start }], wind: 0..1 adds soft rushing air, effects: see sounds.js. Returns a 48 kHz stereo AudioBuffer of the clip's length.
export async function mixSound(seconds, { tracks = [], wind = 0, level = null, chime = null, effects = [] } = {}) {
  const sr = 48000, ctx = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
  // with sound effects on top of music and voice, a limiter keeps the loud moments from crackling (clips without effects sound exactly as before)
  const master = effects.length ? (() => { const c = ctx.createDynamicsCompressor(); c.threshold.value = -4; c.knee.value = 3; c.ratio.value = 20; c.attack.value = 0.003; c.release.value = 0.25; c.connect(ctx.destination); return c; })() : ctx.destination;
  for (const t of tracks) { if (!t?.buffer) continue; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = t.buffer; const from = t.start || 0, v = t.gain ?? 1; g.gain.setValueAtTime(v, 0); const end = Math.min(seconds, from + t.buffer.duration); if (!t.voice && end >= seconds - 0.01) { g.gain.setValueAtTime(v, Math.max(0, seconds - 0.8)); g.gain.linearRampToValueAtTime(0, seconds); } s.connect(g).connect(master); s.start(from); }
  if (wind > 0) { // brown noise through a moving filter
    const n = Math.ceil(seconds * sr), b = ctx.createBuffer(2, n, sr); for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let y = 0, seed = 7 + c; for (let i = 0; i < n; i++) { seed = (seed * 16807) % 2147483647; y = (y + 0.02 * (seed / 1073741823.5 - 1)) / 1.02; d[i] = y * 3.5; } }
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); s.buffer = b; f.type = 'lowpass'; f.Q.value = 0.6; for (let t = 0; t <= seconds; t += 0.25) { const u = level ? Math.max(0, Math.min(1, level(t))) : 0.6; f.frequency.linearRampToValueAtTime(250 + 900 * u + 160 * Math.sin(t * 1.7), t); g.gain.linearRampToValueAtTime(wind * (0.25 + 0.55 * u) * (t < 0.2 ? 0 : 1), t); } g.gain.linearRampToValueAtTime(0, seconds); s.connect(f).connect(g).connect(master); s.start();
  }
  addEffects(ctx, master, [...(chime !== null ? [{ name: 'chime', at: chime }] : []), ...effects], seconds);
  return ctx.startRendering();
}

// ---------- the video ----------
// director: a Director that has been load()ed at full size. Calls onFrame(k, total, canvas) as it goes.
// Returns { blob, seconds, video, audio, cover (Blob), bytes }
export async function makeMovie(director, { makeCanvas, sound = null, coverAt = null, onFrame = null, cancelled = () => false, type = 'image/jpeg' }) {
  const D = director, w = Math.round(D.L.W * D.scale) & ~1, h = Math.round(D.L.H * D.scale) & ~1, fps = D.fps, total = D.total, seconds = total / fps;
  const canvas = makeCanvas(w, h), c = canvas.getContext('2d', { alpha: false }); const v = await pickVideo(w, h, fps, makeCanvas); let a = await pickAudio(); if (a && a.mux !== 'aac' && !sound) a = null; // a silent track only helps if every app can read it
  const target = new ArrayBufferTarget(), muxer = new Muxer({ target, fastStart: 'in-memory', video: { codec: v.mux, width: w, height: h, frameRate: fps }, ...(a ? { audio: { codec: a.mux, sampleRate: 48000, numberOfChannels: 2 } } : {}), firstTimestampBehavior: 'offset' });
  let failed = null; const ve = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failed = e; } }); ve.configure(v.cfg);
  if (a) { // sound first: it is quick, and a problem shows before the long part
    const ae = new AudioEncoder({ output: (chunk, meta) => muxer.addAudioChunk(chunk, meta), error: (e) => { failed = e; } }); ae.configure(a.cfg); const n = Math.ceil(seconds * 48000), L = sound ? sound.getChannelData(0) : null, R = sound ? sound.getChannelData(sound.numberOfChannels > 1 ? 1 : 0) : null;
    for (let o = 0; o < n; o += 4800) { const m = Math.min(4800, n - o), d = new Float32Array(2 * m); if (L) { d.set(L.subarray(o, o + m), 0); d.set(R.subarray(o, o + m), m); } const q = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: m, numberOfChannels: 2, timestamp: Math.round(o / 48000 * 1e6), data: d }); ae.encode(q); q.close(); } await ae.flush(); ae.close();
  }
  const coverK = Math.max(0, Math.min(total - 1, Math.round((coverAt ?? (((D.lead || 0) + D.frames) / fps + Math.min(1.2, D.hold / fps * 0.6))) * fps))); let cover = null;
  for (let k = 0; k < total; k++) {
    if (cancelled()) { D.stop = true; try { ve.close(); } catch { /* fine */ } return null; } if (failed) throw failed;
    await D.frame(k, c); const f = new VideoFrame(canvas, { timestamp: Math.round(k * 1e6 / fps), duration: Math.round(1e6 / fps) }); ve.encode(f, { keyFrame: k % (2 * fps) === 0 }); f.close(); if (k === coverK) cover = await toBlob(canvas, type); onFrame?.(k + 1, total, canvas);
    while (ve.encodeQueueSize > 4) await new Promise(r => { if ('ondequeue' in ve) ve.addEventListener('dequeue', r, { once: true }); else setTimeout(r, 3); }); // an event, because timers crawl while the window is hidden
  }
  await ve.flush(); ve.close(); if (failed) throw failed; muxer.finalize(); const blob = new Blob([target.buffer], { type: 'video/mp4' }); return { blob, bytes: blob.size, seconds, width: w, height: h, fps, video: v.name, hardware: v.hardware, audio: a?.name || 'none', cover };
}
export const toBlob = (canvas, type = 'image/jpeg', q = 0.93) => (canvas.convertToBlob ? canvas.convertToBlob({ type, quality: q }) : new Promise(r => canvas.toBlob(r, type, q)));
