// What can be put on top of a video frame: arrows, emoji, circles and name tags that stay with a
// thing, an opening and a closing card, the channel's name and logo. Plain 2D canvas, like frame.js.

const TAU = Math.PI * 2, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), back = (t) => { t = clamp(t, 0, 1) - 1; return 1 + 2.4 * t * t * t + 1.4 * t * t; }, out = (t) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
export const rgbOf = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
export const bright = (h) => { const [r, g, b] = rgbOf(h); return (0.3 * r + 0.59 * g + 0.11 * b) / 255; };
export const inkOn = (h) => (bright(h) > 0.56 ? '#14110a' : '#ffffff'); // letters that can be read on a color
const rounded = (c, x, y, w, h, r) => { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); };

// ---------- pointing at things ----------
// pins: [{ s: the sticker, x, y: its place in the picture (0..1), w, h: how big the thing looks (0..1) }], box: the picture on the canvas
export function drawStickers(c, box, pins, T, th, font) {
  const k = clamp(Math.min(box.w, box.h) / 520, 0.6, 1.5); for (const p of pins || []) {
    const s = p.s, from = s.at || 0, age = T - from, left = (s.for ?? 1e9) - age; if (age < 0 || left < 0) continue; const pop = age < 0.4 && from > 0 ? back(age / 0.35) : 1, go = left < 0.2 ? left / 0.2 : 1, z = (s.size || 1) * k * pop * go; if (z <= 0.01) continue; const x = box.x + p.x * box.w, y = box.y + p.y * box.h, bob = Math.sin(T * 4.2) * 5 * k, col = s.color || th.accent; c.save(); c.lineJoin = 'round'; c.lineCap = 'round';
    if (s.kind === 'ring') { const rx = Math.max(p.w * box.w * 0.62, 34 * k) * (s.size || 1), ry = Math.max(p.h * box.h * 0.62, 34 * k) * (s.size || 1), draw = from > 0 || T > 0 ? out(age / 0.5) : 1; c.translate(x, y); c.rotate(-0.08); c.globalAlpha = go; for (const [w, q] of [[11 * k, 'rgba(0,0,0,0.55)'], [6.5 * k, col]]) { c.strokeStyle = q; c.lineWidth = w; c.beginPath(); c.ellipse(0, 0, rx, ry, 0, -2.2, -2.2 + TAU * 1.04 * draw); c.stroke(); } }
    else if (s.kind === 'arrow') { // points at the thing from `angle`: 0 from above, 90 from the right
      const a = ((s.angle ?? 35) - 90) * Math.PI / 180, u = [Math.cos(a), Math.sin(a)], gap = 12 * k + Math.min(p.w * box.w, p.h * box.h) * 0.28 + bob, L = 118 * z; c.translate(x + u[0] * gap, y + u[1] * gap); c.rotate(a); const w = 13 * z, H = 44 * z; c.beginPath(); c.moveTo(0, 0); c.lineTo(H, -0.72 * H); c.lineTo(H, -w); c.lineTo(L, -w * 0.72); c.quadraticCurveTo(L + 9 * z, 0, L, w * 0.72); c.lineTo(H, w); c.lineTo(H, 0.72 * H); c.closePath(); c.lineWidth = 15 * z; c.strokeStyle = 'rgba(0,0,0,0.72)'; c.stroke(); c.lineWidth = 7 * z; c.strokeStyle = '#ffffff'; c.stroke(); c.fillStyle = col; c.fill(); if (s.text) { c.rotate(-a); font(c, 34 * z, 800); c.textAlign = u[0] > 0.35 ? 'left' : u[0] < -0.35 ? 'right' : 'center'; c.textBaseline = 'middle'; let tx = u[0] * (L + 18 * z), ty = u[1] * (L + 26 * z); const tw = c.measureText(s.text).width, X0 = x + u[0] * gap, Y0 = y + u[1] * gap, room = 8 * k, near = (v) => (c.textAlign === 'left' ? [v, v + tw] : c.textAlign === 'right' ? [v - tw, v] : [v - tw / 2, v + tw / 2]); let [l, r] = near(X0 + tx); if (l < box.x + room || r > box.x + box.w - room) { c.textAlign = 'center'; tx = clamp(X0 + u[0] * L, box.x + room + tw / 2, Math.max(box.x + room + tw / 2, box.x + box.w - room - tw / 2)) - X0; ty = u[1] * L - 0.9 * H - 20 * z; if (Y0 + ty < box.y + 24 * z) ty = u[1] * L + 0.9 * H + 20 * z; } ty = clamp(Y0 + ty, box.y + 22 * z, box.y + box.h - 22 * z) - Y0; c.lineWidth = 9 * z; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.strokeText(s.text, tx, ty); c.fillStyle = '#ffffff'; c.fillText(s.text, tx, ty); } }
    else if (s.kind === 'emoji') { c.translate(x, y - p.h * box.h * 0.5 - 40 * z + bob); c.rotate(0.07 * Math.sin(T * 3)); c.font = `${Math.round(84 * z)}px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 14 * z; c.shadowOffsetY = 5 * z; c.fillStyle = '#ffffff'; c.fillText(s.text || '\u{1F440}', 0, 0); }
    else { const t = s.text || '?'; font(c, 27 * z, 700); const w = c.measureText(t).width + 30 * z, h = 44 * z, yy = y - p.h * box.h * 0.5 - 26 * z - h / 2; c.globalAlpha = go; c.beginPath(); c.moveTo(x - 8 * z, yy + h / 2 - 1); c.lineTo(x, yy + h / 2 + 13 * z); c.lineTo(x + 8 * z, yy + h / 2 - 1); c.fillStyle = s.color || 'rgba(10,13,20,0.86)'; c.fill(); rounded(c, x - w / 2, yy - h / 2, w, h, 12 * z); c.fill(); c.fillStyle = s.color ? inkOn(s.color) : '#ffffff'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, x, yy + 1 * z); } c.restore(); }
}

// The same shapes without their little movements, for the mouse: where a sticker can be grabbed.
// hold: the place it points at, seen from its tip, so it never jumps when it is picked up; grip: the
// place of the dot that turns or resizes it; gap: from the middle of its thing to its tip.
export function stickerShape(c, box, p, font) {
  const s = p.s, k = clamp(Math.min(box.w, box.h) / 520, 0.6, 1.5), z = (s.size || 1) * k, x = box.x + p.x * box.w, y = box.y + p.y * box.h, half = p.h * box.h * 0.5, me = { kind: s.kind, k, x, y };
  if (s.kind === 'ring') { const w = Math.max(p.w * box.w * 0.62, 34 * k), v = Math.max(p.h * box.h * 0.62, 34 * k), rx = w * (s.size || 1), ry = v * (s.size || 1); return { ...me, rx, ry, base: Math.sqrt(w * v), hold: [x, y], grip: [x + rx * 0.707, y + ry * 0.707] }; }
  if (s.kind === 'arrow') { const a = ((s.angle ?? 35) - 90) * Math.PI / 180, u = [Math.cos(a), Math.sin(a)], gap = 12 * k + Math.min(p.w * box.w, p.h * box.h) * 0.28, at = (d) => [x + u[0] * d, y + u[1] * d]; return { ...me, gap, tip: at(gap), tail: at(gap + 118 * z), wide: 32 * z, hold: at(gap - 12 * k), grip: at(gap + 118 * z + 14 * k) }; }
  if (s.kind === 'emoji') { const r = 42 * z, cy = y - half - 40 * z; return { ...me, box: [x - r, cy - r, x + r, cy + r], hold: [x, y - half], grip: [x + r, cy + r] }; }
  font(c, 27 * z, 700); const w = c.measureText(s.text || '?').width + 30 * z, v = 44 * z, cy = y - half - 26 * z - v / 2; return { ...me, box: [x - w / 2, cy - v / 2, x + w / 2, cy + v / 2], hold: [x, y - half], grip: [x + w / 2, cy + v / 2] };
}

// ---------- name and logo ----------
export const brandSize = (c, font, name, logo, px) => { const lw = logo ? px * 1.5 * logo.width / logo.height : 0; font(c, px, 700); return lw + (logo && name ? 10 : 0) + (name ? c.measureText(name).width : 0); };
// x: left edge, y: middle. px: size of the letters
export function drawBrand(c, font, name, logo, x, y, px, color, halo = false) {
  c.save(); if (halo) { c.shadowColor = 'rgba(0,0,0,0.7)'; c.shadowBlur = px * 0.35; } if (logo) { const h = px * 1.5, w = h * logo.width / logo.height; c.drawImage(logo, x, y - h / 2, w, h); x += w + 10; } if (name) { font(c, px, 700); c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.fillStyle = color; c.fillText(name, x, y + px * 0.35); } c.restore();
}

// ---------- opening and closing card ----------
// t: seconds since the card came, dur: how long it stays, last: the closing one
export function drawCard(c, L, card, { title, line, t, dur, last, th, font, wrap, name, logo }) {
  const { W, H } = L, F = L.F, solid = card.look === 'solid', back0 = card.color || th.bg0, top = F.top + 20, bottom = H - F.bottom - 20, wide = (W - 2 * F.side) * 0.9, lift = solid ? 1 : out(t / 0.18) * (last ? 1 : 1 - clamp((t - dur + 0.22) / 0.22, 0, 1)); c.save(); c.globalAlpha = (solid ? 1 : 0.78) * lift;
  if (solid && !card.color) { const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, th.bg0); g.addColorStop(1, th.bg1); c.fillStyle = g; } else c.fillStyle = back0; c.fillRect(0, 0, W, H); const ink = card.color ? inkOn(card.color) : th.text; c.globalAlpha = lift; let px = W > H ? 118 : 124, A = [], B = []; for (; px > 34; px -= 3) { font(c, px, 800); A = title ? wrap(c, title, wide) : []; const bad = A.length > 5 || A.some(l => c.measureText(l).width > wide); font(c, px * 0.5, 700); B = line ? wrap(c, line, wide) : []; if (!bad && B.length <= 3 && !B.some(l => c.measureText(l).width > wide) && A.length * px * 1.1 + B.length * px * 0.6 + (logo || name ? px : 0) < (bottom - top) * 0.8) break; }
  const tall = A.length * px * 1.1 + (B.length ? 0.25 * px + B.length * px * 0.6 : 0) + ((last && name) || logo ? px * 1.05 : 0), s = back(Math.max(0, t) / 0.32 + 0.12); c.translate(W / 2, (top + bottom) / 2); c.scale(s, s); let y = -tall / 2; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; if (logo) { const h = px * 0.95, w = Math.min(wide, h * logo.width / logo.height); c.drawImage(logo, -w / 2, y - 0.1 * px, w, w * logo.height / logo.width); y += px * 1.05; }
  font(c, px, 800); c.fillStyle = ink; for (const l of A) { y += px * 1.1; c.fillText(l, 0, y - px * 0.28); } if (B.length) { y += px * 0.25; font(c, px * 0.5, 700); c.fillStyle = card.color ? ink : th.accent; for (const l of B) { y += px * 0.6; c.fillText(l, 0, y - px * 0.16); } } if (last && name && !logo) { y += px * 0.85; font(c, px * 0.55, 800); c.fillStyle = card.color ? ink : th.accent; c.fillText(name, 0, y); } c.restore();
}
