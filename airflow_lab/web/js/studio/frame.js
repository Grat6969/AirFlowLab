// Lays out one video frame: title, timer, colour scale, the sides with their
// numbers, reply bubble, result and small print. Plain 2D canvas, so it runs the
// same in the app and in the test rig. Key text stays clear of the buttons and
// captions that TikTok, Reels and Shorts draw over a video.

import { scaleLUT } from './render.js';

export const FORMATS = {
  vertical: { label: 'Vertical 9:16 (TikTok, Reels, Shorts)', w: 1080, h: 1920, top: 140, bottom: 262, side: 40, btn: 130 },
  portrait: { label: 'Portrait 4:5 (Instagram feed)', w: 1080, h: 1350, top: 56, bottom: 60, side: 40, btn: 0 },
  square: { label: 'Square 1:1', w: 1080, h: 1080, top: 40, bottom: 44, side: 36, btn: 0 },
  wide: { label: 'Wide 16:9 (YouTube)', w: 1920, h: 1080, top: 48, bottom: 48, side: 60, btn: 0 },
};
export const THEMES = {
  night: { bg0: '#171c2b', bg1: '#080a11', strip: '#1d2436', text: '#ffffff', dim: '#a9b3c7', accent: '#ffcf3f', good: '#3ddc97', line: 'rgba(255,255,255,0.16)', chip: 'rgba(9,12,20,0.74)', scene: [17, 21, 31], ambient: 0.55, sun: 1.25 },
  lab: { bg0: '#f4f1ea', bg1: '#dfe4ec', strip: '#ffffff', text: '#12151d', dim: '#566074', accent: '#c8321f', good: '#12875a', line: 'rgba(20,26,40,0.22)', chip: 'rgba(255,255,255,0.86)', scene: [196, 204, 216], ambient: 0.85, sun: 1.15, light: true },
  blueprint: { bg0: '#12356b', bg1: '#081d42', strip: '#174180', text: '#f2f7ff', dim: '#a9c4ee', accent: '#7fe3ff', good: '#7dffb8', line: 'rgba(170,210,255,0.35)', chip: 'rgba(6,24,58,0.78)', scene: [16, 46, 96], ambient: 0.7, sun: 1.1 },
  sunset: { bg0: '#46204f', bg1: '#160a22', strip: '#4d2658', text: '#fff6ee', dim: '#d9b8cc', accent: '#ff9a4d', good: '#ffd75e', line: 'rgba(255,220,200,0.22)', chip: 'rgba(30,12,38,0.76)', scene: [50, 26, 58], ambient: 0.6, sun: 1.25 },
};
const FONT = '"Rubik", "Segoe UI Black", "Segoe UI", sans-serif';
const font = (c, px, w = 700) => { c.font = `${w} ${px}px ${FONT}`; };
export const ease = (t) => { t = Math.max(0, Math.min(1, t)); return 1 - Math.pow(1 - t, 3); };
const back = (t) => { t = Math.max(0, Math.min(1, t)) - 1; return 1 + 2.4 * t * t * t + 1.4 * t * t; };
function rr(c, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
function wrap(c, text, max) { const out = []; for (const para of String(text).split('\n')) { let line = ''; for (const w of para.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (line && c.measureText(t).width > max) { out.push(line); line = w; } else line = t; } if (line) out.push(line); } return out; }
// biggest size at which text fits in `lines` lines, and balanced so no word is left alone
function fit(c, text, max, lines, from, to, w) { for (let s = from; s >= to; s -= 2) { font(c, s, w); const l = wrap(c, text, max); if (l.length <= lines && l.every(q => c.measureText(q).width <= max)) { if (l.length > 1 && !String(text).includes('\n')) { let lo = max * 0.5, hi = max; for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; wrap(c, text, m).length <= l.length ? hi = m : lo = m; } return { size: s, lines: wrap(c, text, hi) }; } return { size: s, lines: l }; } } font(c, to, w); return { size: to, lines: wrap(c, text, max).slice(0, lines) }; }

// ---------- numbers ----------
export const toUnit = { temp: (v, u) => (u === 'us' ? v * 9 / 5 + 32 : v), speed: (v, u) => (u === 'us' ? v * 2.23694 : v * 3.6), force: (v, u) => (u === 'us' ? v * 0.224809 : v) };
export function showValue(what, v, units, fine = false) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–'; const r = (x, d) => { const s = x.toFixed(d); return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s; };
  if (what === 'temp' || what === 'roomtemp') return r(toUnit.temp(v, units), fine ? 1 : 0) + (units === 'us' ? '°F' : '°C');
  if (what === 'speed') { const s = toUnit.speed(v, units); return r(s, s < 9.95 ? 1 : 0) + (units === 'us' ? ' mph' : ' km/h'); }
  if (what === 'smoke') return r(v * 100, v < 0.0995 ? 1 : 0) + '%'; if (what === 'escaped') return r(v * 100, v < 0.0995 ? 1 : 0) + '%';
  if (what === 'drag' || what === 'lift') { const f = toUnit.force(v, units), a = Math.abs(f); return r(f, a < 1 ? 2 : a < 20 ? 1 : 0) + (units === 'us' ? ' lb' : ' N'); } if (what === 'dragcoef') return r(v, 2); return r(v, 2);
}
export const SAY = { temp: 'air here', roomtemp: 'room average', speed: 'air speed here', smoke: 'as thick as at the source', escaped: 'of it got out', drag: 'of drag', dragcoef: 'drag coefficient', lift: 'of lift', none: '' };
export function clock(t, run) { if (run <= 12) return t.toFixed(run <= 3 ? 2 : 1) + ' s'; const s = Math.floor(t + 1e-6), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s % 60).padStart(2, '0'); }
export function pace(run, clip) { const k = run / clip; return k >= 1.15 ? `${k >= 9.5 ? Math.round(k) : +k.toFixed(1)}× speed` : k <= 0.87 ? `${1 / k >= 9.5 ? Math.round(1 / k) : +(1 / k).toFixed(1)}× slow-mo` : 'real time'; }

// ---------- layout ----------
export function layout(fmtName, sides, aspect, want, hasText, strip = true) {
  const F = FORMATS[fmtName] || FORMATS.vertical, { w: W, h: H } = F, x0 = F.side, x1 = W - F.side, wide = W > H; let y = F.top; const title = hasText ? { x: wide ? x0 : x0 + 20, y, w: wide ? x1 - x0 : x1 - x0 - 40, h: wide ? 130 : fmtName === 'vertical' ? 222 : 170 } : { x: x0, y, w: x1 - x0, h: 0 };
  y += title.h + (title.h ? 18 : 0); const row = { x: x0, y, w: x1 - x0, h: 58 }; y += row.h + 16; const foot = { x: x0, y: H - F.bottom - 34, w: x1 - x0, h: 34 }, A = { x: x0, y, w: x1 - x0, h: foot.y - 12 - y }, gap = 18, headOf = (pw) => (strip ? (pw < 620 ? 84 : 92) : 0);
  let cols = 1; if (want === 'side') cols = sides; else if (want === 'grid') cols = Math.ceil(Math.sqrt(sides)); else if (want !== 'stack') { let best = -1; for (let c = 1; c <= sides; c++) { const r = Math.ceil(sides / c); if (c * r - sides > 1) continue; const pw = (A.w - gap * (c - 1)) / c, ph = (A.h - gap * (r - 1)) / r - headOf(pw), sc = Math.min(pw / aspect, ph) * Math.sqrt(aspect) * (c > 1 && pw < 330 ? 0.6 : 1); if (sc > best + 1e-6) { best = sc; cols = c; } } }
  const rows = Math.ceil(sides / cols), pw = Math.floor((A.w - gap * (cols - 1)) / cols), ph = Math.floor((A.h - gap * (rows - 1)) / rows), head = headOf(pw); const panels = []; for (let i = 0; i < sides; i++) { const r = Math.floor(i / cols), c = i % cols, inRow = Math.min(cols, sides - r * cols), off = (A.w - inRow * pw - gap * (inRow - 1)) / 2; panels.push({ x: Math.round(A.x + off + c * (pw + gap)), y: Math.round(A.y + r * (ph + gap)), w: pw & ~1, h: (((ph - head) & ~1) + head), head, ih: (ph - head) & ~1 }); }
  return { F, W, H, title, row, panels, foot, area: A };
}
// Title and second line share their space: the biggest pair that fits, title in up to 2 lines (3 on its own).
function fitTitle(c, title, q, w, h, max) { for (let s = max; s >= 30; s -= 2) { font(c, s, 800); const A = wrap(c, title, w); if (A.length > (q ? 2 : 3) || A.some(l => c.measureText(l).width > w)) continue; const t = Math.max(28, Math.min(s * 0.68, 56)); let B = []; if (q) { font(c, t, 700); B = wrap(c, q, w); if (B.length > 2 || B.some(l => c.measureText(l).width > w)) continue; } const tall = A.length * s * 1.08 + (q ? 8 + B.length * t * 1.14 : 0); if (tall <= h || s <= 31) { const even = (lines, text, px, wt) => { if (lines.length < 2 || String(text).includes('\n')) return lines; font(c, px, wt); let lo = w * 0.4, hi = w; for (let k = 0; k < 8; k++) { const m = (lo + hi) / 2; wrap(c, text, m).length <= lines.length ? hi = m : lo = m; } return wrap(c, text, hi); }; return { s, t, A: even(A, title, s, 800), B: even(B, q, t, 700), tall }; } } const A = fit(c, title, w, 2, 34, 22, 800), B = q ? fit(c, q, w, 2, 28, 20, 700) : { size: 0, lines: [] }; return { s: A.size, t: B.size, A: A.lines, B: B.lines, tall: A.lines.length * A.size * 1.08 + (q ? 8 + B.lines.length * B.size * 1.14 : 0) }; }

// ---------- drawing ----------
const lutCanvas = new Map();
// env: { makeCanvas(w, h) }
// st: { images: [drawable], T, t, run, clip, values: [{ text, say }], marks: [[x, y] | null], legend: { scale, lo, hi, label }, phase: 'run' | 'result', R (seconds into result), winner, result, handle, safe }
export function compose(c, env, L, scene, st) {
  const { W, H } = L, th = THEMES[scene.theme] || THEMES.night; c.save(); c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
  const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, th.bg0); g.addColorStop(1, th.bg1); c.fillStyle = g; c.fillRect(0, 0, W, H);
  // title and question
  if (L.title.h) { const b = L.title, q = scene.question, o = fitTitle(c, scene.title, q, b.w, b.h, W > H ? 64 : 84), k = Math.min(1, b.h / o.tall); c.save(); c.textAlign = 'center'; c.translate(b.x + b.w / 2, b.y + (b.h - o.tall * k) / 2); c.scale(k, k); let y = 0; font(c, o.s, 800); c.fillStyle = th.text; for (const l of o.A) { y += o.s * 1.08; c.fillText(l, 0, y - o.s * 0.24); } if (q) { y += 8; font(c, o.t, 700); c.fillStyle = th.accent; for (const l of o.B) { y += o.t * 1.14; c.fillText(l, 0, y - o.t * 0.28); } } c.restore(); }
  // timer and colour scale
  const R = L.row; c.textAlign = 'left'; font(c, 34, 700); const dw = c.measureText('0').width, wide = (q) => [...q].reduce((a, ch) => a + (/\d/.test(ch) ? dw : c.measureText(ch).width), 0), cw = Math.max(wide(clock(st.run, st.run)), wide(clock(0, st.run))); font(c, 21, 500); const speedText = pace(st.run, st.clip), tw = 60 + cw + 18 + c.measureText(speedText).width + 24;
  rr(c, R.x, R.y, tw, R.h, R.h / 2); c.fillStyle = th.light ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,0.09)'; c.fill(); { const cx = R.x + 32, cy = R.y + R.h / 2; c.strokeStyle = th.accent; c.lineWidth = 4; c.beginPath(); c.arc(cx, cy + 1, 14, 0, Math.PI * 2); c.stroke(); c.beginPath(); c.moveTo(cx, cy + 1); const a = -Math.PI / 2 + Math.PI * 2 * (st.run ? st.t / st.run : 0); c.lineTo(cx + 9 * Math.cos(a), cy + 1 + 9 * Math.sin(a)); c.stroke(); font(c, 34, 700); c.fillStyle = th.text; let x = R.x + 60; for (const ch of clock(st.t, st.run)) { const d = /\d/.test(ch), q = c.measureText(ch).width; c.fillText(ch, x + (d ? (dw - q) / 2 : 0), cy + 12); x += d ? dw : q; } font(c, 21, 500); c.fillStyle = th.dim; c.fillText(speedText, R.x + 60 + cw + 18, cy + 8); }
  const G = st.legend; if (G) { const x = R.x + tw + 34, w = R.x + R.w - x - 6, y = R.y + 30; let lut = lutCanvas.get(G.scale); if (!lut) { lut = env.makeCanvas(256, 1); const q = lut.getContext('2d'), im = q.createImageData(256, 1); im.data.set(scaleLUT(G.scale)); q.putImageData(im, 0, 0); lutCanvas.set(G.scale, lut); } c.save(); rr(c, x, y, w, 22, 11); c.clip(); c.imageSmoothingEnabled = true; c.drawImage(lut, 0, 0, 256, 1, x, y, w, 22); c.restore(); rr(c, x, y, w, 22, 11); c.strokeStyle = th.line; c.lineWidth = 2; c.stroke(); font(c, 23, 600); c.fillStyle = th.text; c.textAlign = 'left'; c.fillText(G.lo, x + 4, R.y + 20); c.textAlign = 'right'; c.fillText(G.hi, x + w - 4, R.y + 20); font(c, 21, 500); c.fillStyle = th.dim; c.textAlign = 'center'; c.fillText(G.label, x + w / 2, R.y + 19); }
  // sides
  const res = st.phase === 'result' ? ease(st.R / 0.45) : 0, N = L.panels.length;
  L.panels.forEach((p, i) => {
    const win = st.winner === i, lose = st.winner !== null && st.winner !== undefined && st.winner >= 0 && !win, hd = p.head, iy = p.y + hd, ih = p.ih; c.save(); rr(c, p.x, p.y, p.w, p.h, 24); c.clip(); if (hd) { c.fillStyle = th.strip; c.fillRect(p.x, p.y, p.w, hd); } if (st.images[i]) c.drawImage(st.images[i], p.x, iy, p.w, ih); else { c.fillStyle = 'rgba(127,127,127,0.1)'; c.fillRect(p.x, iy, p.w, ih); } if (res && lose) { c.fillStyle = `rgba(6,8,14,${0.42 * res})`; c.fillRect(p.x, iy, p.w, ih); }
    const m = st.marks?.[i], ring = (mx, my, r, k) => { c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 9 * k; c.beginPath(); c.arc(mx, my, r, 0, 7); c.stroke(); c.strokeStyle = '#ffffff'; c.lineWidth = 4.5 * k; c.beginPath(); c.arc(mx, my, r, 0, 7); c.stroke(); c.fillStyle = '#ffcf3f'; c.beginPath(); c.arc(mx, my, 5 * k, 0, 7); c.fill(); }, seen = m && m[0] > -0.02 && m[0] < 1.02 && m[1] > 0 && m[1] < 1.02;
    if (seen) ring(p.x + m[0] * p.w, iy + m[1] * ih, 17 * (1 + 0.12 * Math.sin(st.T * 5)), 1);
    c.restore(); rr(c, p.x, p.y, p.w, p.h, 24); c.lineWidth = res && win ? 3 + 6 * res : 3; c.strokeStyle = res && win ? th.good : th.line; c.stroke();
    // the strip: name on the left, what the number is under it, the number on the right
    if (hd) {
      const label = scene.sides[i]?.label || '', v = st.values?.[i], small = p.w < 620, pad = small ? 18 : 26; let left = p.w - 2 * pad, ns = 0; c.textAlign = 'right';
      if (v && v.text) { ns = small ? 54 : 66; font(c, ns, 800); while (c.measureText(v.text).width > p.w * 0.5 && ns > 28) { ns -= 2; font(c, ns, 800); } c.fillStyle = res && win ? th.good : th.text; c.fillText(v.text, p.x + p.w - pad, p.y + hd / 2 + ns * 0.355); left -= c.measureText(v.text).width + 16; }
      c.textAlign = 'left'; const say = v?.say || '', line = (t, y, from, to, wt, col, x0 = 0) => { let s = from; font(c, s, wt); while (c.measureText(t).width > left - x0 && s > to) { s -= 1; font(c, s, wt); } c.fillStyle = col; c.fillText(t, p.x + pad + x0, y); return s; }; const two = label && say, dot = say && seen ? 30 : 0;
      if (label) line(label, two ? p.y + hd * 0.46 : p.y + hd / 2 + (small ? 11 : 13), small ? 31 : 37, 17, 700, th.text); if (say) { const y = two ? p.y + hd * 0.82 : p.y + hd / 2 + 9; if (dot) ring(p.x + pad + 11, y - 8, 9, 0.6); line(say, y, small ? 22 : 26, 14, 500, th.dim, dot); }
    }
    if (res && win && N > 1) { const s = back((st.R - 0.15) / 0.45), small = p.w < 620; if (s > 0) { void small; c.save(); font(c, 36, 800); const tx = st.badge || 'WINNER', w = c.measureText(tx).width + 88; c.translate(p.x + p.w - w / 2 - 18, p.y + p.head + 50); c.scale(s, s); font(c, 36, 800); rr(c, -w / 2, -32, w, 64, 32); c.fillStyle = th.good; c.fill(); c.strokeStyle = '#07130d'; c.lineWidth = 6; c.lineCap = 'round'; c.beginPath(); c.moveTo(-w / 2 + 26, 0); c.lineTo(-w / 2 + 36, 11); c.lineTo(-w / 2 + 54, -11); c.stroke(); c.fillStyle = '#07130d'; c.textAlign = 'left'; c.fillText(tx, -w / 2 + 66, 13); c.restore(); } }
  });
  // reply bubble for the first few seconds
  const M = scene.comment; if (M && st.T < 4.2) { const s = back(st.T / 0.4 + 0.25) * (1 - ease((st.T - 3.8) / 0.4)); if (s > 0.01) { font(c, 34, 700); const lines = wrap(c, M.text, 560).slice(0, 4); let w = Math.max(...lines.map(l => c.measureText(l).width), 240); font(c, 25, 500); const who = M.user ? `Replying to ${M.user}` : 'Replying to a comment'; w = Math.max(w, c.measureText(who).width) + 138; const h = lines.length * 42 + 74, p = L.panels[0]; c.save(); c.translate(W / 2, p.y + p.h - h / 2 - 24); c.rotate(-0.02); c.scale(s, s); c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 30; c.shadowOffsetY = 8; rr(c, -w / 2, -h / 2, w, h, 26); c.fillStyle = '#ffffff'; c.fill(); c.shadowColor = 'transparent'; c.fillStyle = '#ff5a5f'; c.beginPath(); c.arc(-w / 2 + 56, 0, 32, 0, 7); c.fill(); c.fillStyle = '#fff'; font(c, 32, 800); c.textAlign = 'center'; c.fillText(((M.user || '?').replace(/^@/, '')[0] || '?').toUpperCase(), -w / 2 + 56, 11); c.textAlign = 'left'; font(c, 34, 700); c.fillStyle = '#14161c'; lines.forEach((l, k) => c.fillText(l, -w / 2 + 106, -h / 2 + 46 + k * 42)); font(c, 25, 500); c.fillStyle = '#7a8190'; c.fillText(who, -w / 2 + 106, h / 2 - 22); c.restore(); } }
  // captions at chosen moments
  for (const b of scene.beats || []) { const a = st.T - b.at; if (a < 0 || a > b.for || st.phase === 'result') continue; const s = back(a / 0.28) * (1 - ease((a - b.for + 0.2) / 0.2)); if (s <= 0.01) continue; const q = L.panels[N - 1]; c.save(); const o = fit(c, b.text, (W - 2 * L.F.side) * 0.8, 2, 58, 30, 800); c.translate(W / 2, q.y + q.h - 46 - (o.lines.length - 1) * o.size * 0.55); c.scale(s, s); font(c, o.size, 800); c.textAlign = 'center'; o.lines.forEach((l, k) => { const yy = (k - (o.lines.length - 1) / 2) * o.size * 1.1 + o.size * 0.34; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.lineWidth = o.size * 0.2; c.strokeText(l, 0, yy); c.fillStyle = '#ffffff'; c.fillText(l, 0, yy); }); c.restore(); }
  // what it came to
  if (res && st.result) { const s = back((st.R - 0.05) / 0.45); if (s > 0) { c.save(); const o = fit(c, st.result, W - 2 * L.F.side - 110, 2, 52, 28, 800), h = o.lines.length * o.size * 1.14 + 40; font(c, o.size, 800); const w = Math.max(...o.lines.map(l => c.measureText(l).width)) + 72, last = L.panels[N - 1], first = L.panels[0], stacked = N > 1 && L.panels[1].x === first.x; const mid = L.panels[Math.floor(N / 2)]; c.translate(W / 2, N === 1 ? last.y + last.h - h / 2 - 26 : stacked ? mid.y - h / 2 - 34 : mid.y > first.y ? mid.y - h / 2 - 34 : last.y + last.h - h / 2 - (W < H ? 120 : 60)); c.scale(s, s); c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 34; c.shadowOffsetY = 10; rr(c, -w / 2, -h / 2, w, h, 24); c.fillStyle = th.accent; c.fill(); c.shadowColor = 'transparent'; c.fillStyle = th.light ? '#ffffff' : '#14110a'; c.textAlign = 'center'; o.lines.forEach((l, k) => c.fillText(l, 0, -h / 2 + 20 + (k + 1) * o.size * 1.14 - o.size * 0.3)); c.restore(); } }
  // small print
  const f = L.foot; font(c, 23, 500); c.fillStyle = th.dim; c.textAlign = 'left'; const hd = st.handle || '', hw = hd ? c.measureText(hd).width + 24 : 0; let nt = st.note || ''; while (nt && c.measureText(nt).width > f.w - hw - 6) nt = nt.replace(/\s*\S+…?$/, '') + (/\s/.test(nt) ? '…' : ''); if (nt && nt !== '…') c.fillText(nt, f.x + 4, f.y + 26); if (hd) { font(c, 25, 700); c.textAlign = 'right'; c.fillStyle = th.text; c.globalAlpha = 0.85; c.fillText(hd, f.x + f.w - 4, f.y + 26); c.globalAlpha = 1; }
  if (st.safe && L.F.btn) { c.fillStyle = 'rgba(255,60,90,0.22)'; c.fillRect(0, 0, W, 108); c.fillRect(0, H - 372, W, 372); c.fillRect(W - 126, H * 0.46, 126, H * 0.54 - 372); font(c, 26, 600); c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText('covered by the app', W / 2, 66); c.fillText('caption and account name go here', W / 2, H - 180); }
  c.restore();
}
