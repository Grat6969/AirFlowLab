// Floor plan: the room from above. Drag things to move them, drag the
// small dot to turn them. Back wall (z = 0) at the top.

import { dirFrom, fanSpeed, wallYaw } from './scenario.js';
import { lenText } from './units.js';
import { keepIn } from './room/mouse.js';

const KIND_NAME = { bed: 'Bed', desk: 'Desk', dresser: 'Dresser', couch: 'Couch', wardrobe: 'Wardrobe', nightstand: 'Nightstand', other: 'Furniture' };

const COL = {
  fan: '#4f86f0', ac: '#3cc8e6', opening: '#5ac878', heat: '#f08a3c', furniture: '#7d8aa8', person: '#e8b89c',
};
const KIND_FILL = { bed: '#3d4a6e', desk: '#5a4632', dresser: '#54402e', couch: '#3c5248', wardrobe: '#4c3a2a', nightstand: '#5a4634', other: '#4a4c56' };

export class Plan {
  constructor(canvas, cat, { onSelect, onChange }) {
    this.cv = canvas; this.cat = cat; this.onSelect = onSelect; this.onChange = onChange;
    this.sel = null; this.scen = null; this.drag = null;
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    canvas.addEventListener('pointerup', (e) => this.up(e));
    canvas.addEventListener('pointercancel', (e) => this.up(e));
    new ResizeObserver(() => this.draw()).observe(canvas);
  }

  set(scen) { this.scen = scen; this.draw(); }
  select(id) { this.sel = id; this.draw(); }

  geom() {
    const r = this.cv.getBoundingClientRect(), dpr = devicePixelRatio || 1;
    const S = Math.max(50, Math.floor(r.width));
    if (this.cv.width !== Math.floor(S * dpr)) { this.cv.width = Math.floor(S * dpr); this.cv.height = Math.floor(S * dpr); }
    const R = this.scen.room, m = 22;
    const sc = (S - 2 * m) / Math.max(R.width, R.depth);
    const ox = (S - R.width * sc) / 2, oy = (S - R.depth * sc) / 2;
    return { S, dpr, sc, ox, oy, px: (x) => ox + x * sc, py: (z) => oy + z * sc, wx: (px) => (px - ox) / sc, wz: (py) => (py - oy) / sc };
  }

  // Everything drawn, as shapes for hit tests: {id, kind:'rect'|'circle'|'seg', ...}
  items() {
    const s = this.scen, out = [];
    const R = s.room;
    for (const o of s.objects) {
      const t = this.cat.types[o.type];
      const cat = t.category;
      if (t.mount === 'wall') {
        const len = o.width ?? o.size ?? 0.5;
        const a = wallPt(R, o.wall, o.along - len / 2), b = wallPt(R, o.wall, o.along + len / 2);
        const depth = o.type === 'window_ac' ? 0.28 : o.type === 'minisplit' ? 0.22 : 0.08;
        out.push({ id: o.id, o, shape: 'seg', a, b, depth, color: COL[cat], wall: o.wall });
      } else if (o.type === 'ceiling_fan') {
        out.push({ id: o.id, o, shape: 'circle', c: [o.x, o.z], r: o.diameter / 2, color: COL.fan, dashed: true });
      } else if (o.type === 'ceiling_vent') {
        out.push({ id: o.id, o, shape: 'rect', c: [o.x, o.z], h: [o.size / 2, o.size / 2], yaw: 0, color: COL.ac, dashed: true });
      } else if (o.type === 'floor_vent') {
        out.push({ id: o.id, o, shape: 'rect', c: [o.x, o.z], h: [o.width / 2, o.length / 2], yaw: 0, color: COL.ac });
      } else if (o.type === 'box') {
        out.push({ id: o.id, o, shape: 'rect', c: [o.x, o.z], h: [o.width / 2, o.depth / 2], yaw: o.yaw, color: COL.furniture, fill: KIND_FILL[o.kind], rot: true });
      } else if (o.type === 'heat_source') {
        out.push({ id: o.id, o, shape: 'rect', c: [o.x, o.z], h: [o.width / 2, o.depth / 2], yaw: o.yaw, color: COL.heat, fill: '#5a3018', rot: true });
      } else if (o.type === 'person') {
        out.push(personShape(o, o.id));
      } else if (o.type === 'spot') {
        out.push({ id: o.id, o, shape: 'circle', spot: true, c: [o.x, o.z], r: 0.08, color: '#ffcf3f' });
      } else if (o.type === 'portable_ac') {
        out.push({ id: o.id, o, shape: 'rect', c: [o.x, o.z], h: [0.22, 0.18], yaw: o.yaw, color: COL.ac, fill: '#1c3c48', rot: true, arrow: true });
      } else {
        const w = o.type === 'tower_fan' ? 0.12 : (o.size ?? 0.4);
        const d = o.type === 'box_fan' ? 0.14 : o.type === 'tower_fan' ? 0.25 : 0.12;
        out.push({ id: o.id, o, shape: 'rect', c: [o.x, o.z], h: [Math.max(w, 0.2) / 2, d / 2], yaw: o.yaw, color: COL.fan, fill: '#1c2c52', rot: true, arrow: true });
      }
    }
    out.push(personShape(s.person, '__you', true));
    return out;
  }

  draw() {
    if (!this.scen) return;
    const g = this.geom(), ctx = this.cv.getContext('2d'), R = this.scen.room;
    ctx.setTransform(g.dpr, 0, 0, g.dpr, 0, 0);
    ctx.clearRect(0, 0, g.S, g.S);
    // floor and grid
    ctx.fillStyle = '#171c25'; ctx.fillRect(g.px(0), g.py(0), R.width * g.sc, R.depth * g.sc);
    ctx.strokeStyle = 'rgba(140,155,180,0.12)'; ctx.lineWidth = 1; ctx.beginPath();
    const us = this.units !== 'metric', step = us ? 0.3048 : 0.5;  // a line every foot, or every half meter
    for (let x = step; x < R.width - 0.01; x += step) { ctx.moveTo(g.px(x), g.py(0)); ctx.lineTo(g.px(x), g.py(R.depth)); }
    for (let z = step; z < R.depth - 0.01; z += step) { ctx.moveTo(g.px(0), g.py(z)); ctx.lineTo(g.px(R.width), g.py(z)); }
    ctx.stroke();
    ctx.strokeStyle = '#8a96aa'; ctx.lineWidth = 3; ctx.strokeRect(g.px(0), g.py(0), R.width * g.sc, R.depth * g.sc);
    ctx.fillStyle = '#8b97ab'; ctx.font = '11px Segoe UI, sans-serif'; ctx.textAlign = 'center';
    const u = us ? 'us' : 'metric';
    ctx.fillText('Back wall', g.S / 2, g.py(0) - 7);
    ctx.fillText(`Front wall. Room ${lenText(R.width, u)} by ${lenText(R.depth, u)}`, g.S / 2, g.py(R.depth) + 15);
    ctx.save(); ctx.translate(g.px(0) - 8, g.S / 2); ctx.rotate(-Math.PI / 2); ctx.fillText('Left wall', 0, 0); ctx.restore();
    ctx.save(); ctx.translate(g.px(R.width) + 12, g.S / 2); ctx.rotate(Math.PI / 2); ctx.fillText('Right wall', 0, 0); ctx.restore();

    const items = this.items();
    // draw furniture first, then the rest, people last
    const order = (it) => (it.o?.type === 'box' ? 0 : it.dashed ? 3 : it.spot ? 4 : it.person ? 2 : 1);
    for (const it of [...items].sort((a, b) => order(a) - order(b))) this.drawItem(ctx, g, it, it.id === this.sel);
  }

  drawItem(ctx, g, it, sel) {
    ctx.save();
    ctx.lineWidth = sel ? 2.5 : 1.5;
    ctx.strokeStyle = sel ? '#ffffff' : it.color;
    if (it.dashed) ctx.setLineDash([4, 3]);
    if (it.shape === 'seg') {
      const [a, b] = [it.a, it.b];
      const yaw = wallYaw(it.wall) * Math.PI / 180, n = [Math.sin(yaw), Math.cos(yaw)];
      ctx.fillStyle = it.color + '55';
      ctx.beginPath();
      ctx.moveTo(g.px(a[0]), g.py(a[1])); ctx.lineTo(g.px(b[0]), g.py(b[1]));
      ctx.lineTo(g.px(b[0] + n[0] * it.depth), g.py(b[1] + n[1] * it.depth)); ctx.lineTo(g.px(a[0] + n[0] * it.depth), g.py(a[1] + n[1] * it.depth));
      ctx.closePath(); ctx.fill(); ctx.stroke();
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const o = it.o;
      if (o.type === 'window_fan' || o.type === 'window_ac' || o.type === 'minisplit') {
        const out = o.type === 'window_fan' && o.mode === 'exhaust';
        const s = [mid[0] + n[0] * (it.depth + 0.05), mid[1] + n[1] * (it.depth + 0.05)];
        arrow(ctx, g, out ? [s[0] + n[0] * 0.45, s[1] + n[1] * 0.45] : s, out ? s : [s[0] + n[0] * 0.5, s[1] + n[1] * 0.5], it.color);
      }
      label(ctx, g, [mid[0] + n[0] * (it.depth + 0.16), mid[1] + n[1] * (it.depth + 0.16)], shortName(o));
    } else if (it.shape === 'circle') {
      ctx.beginPath(); ctx.arc(g.px(it.c[0]), g.py(it.c[1]), it.r * g.sc, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(g.px(it.c[0]), g.py(it.c[1]), 4, 0, Math.PI * 2); ctx.fillStyle = it.color; ctx.fill();
      label(ctx, g, [it.c[0], it.c[1] + it.r + 0.12], shortName(it.o));
    } else if (it.person) {
      this.drawPerson(ctx, g, it, sel);
    } else {
      const corners = rectCorners(it.c, it.h, it.yaw || 0);
      ctx.beginPath(); corners.forEach((p, k) => (k ? ctx.lineTo(g.px(p[0]), g.py(p[1])) : ctx.moveTo(g.px(p[0]), g.py(p[1])))); ctx.closePath();
      ctx.fillStyle = it.fill || (it.color + '33'); ctx.fill(); ctx.stroke();
      ctx.setLineDash([]);
      if (it.arrow) {
        const d = dirFrom(it.yaw, 0), sp = fanSpeed(it.o, this.cat) || 1;
        const s = [it.c[0] + d[0] * (it.h[1] + 0.04), it.c[1] + d[2] * (it.h[1] + 0.04)];
        arrow(ctx, g, s, [s[0] + d[0] * 0.25 * sp, s[1] + d[2] * 0.25 * sp], it.color);
        if (it.o.oscillate) {
          ctx.strokeStyle = it.color + '88'; ctx.setLineDash([2, 3]); ctx.beginPath();
          const a0 = (it.yaw - it.o.osc_angle / 2) * Math.PI / 180, a1 = (it.yaw + it.o.osc_angle / 2) * Math.PI / 180;
          for (let k = 0; k <= 16; k++) { const a = a0 + (a1 - a0) * k / 16, rr = 0.6; const p = [it.c[0] + Math.sin(a) * rr, it.c[1] + Math.cos(a) * rr]; k ? ctx.lineTo(g.px(p[0]), g.py(p[1])) : ctx.moveTo(g.px(p[0]), g.py(p[1])); }
          ctx.stroke();
        }
      }
      const o = it.o;
      const text = o.type === 'box' ? (o.name && o.name !== 'Furniture' ? o.name : KIND_NAME[o.kind] || 'Furniture') : o.type === 'heat_source' ? `${o.name} ${Math.round(o.power)} W` : shortName(o);
      label(ctx, g, it.c, text, true);
    }
    if (sel && this.rotatable(it)) {
      const h = this.handlePos(it);
      ctx.setLineDash([]); ctx.strokeStyle = '#ffffff88'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(g.px(it.c[0]), g.py(it.c[1])); ctx.lineTo(g.px(h[0]), g.py(h[1])); ctx.stroke();
      ctx.beginPath(); ctx.arc(g.px(h[0]), g.py(h[1]), 7, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill();
    }
    ctx.restore();
  }

  drawPerson(ctx, g, it, sel) {
    const p = it.o;
    ctx.fillStyle = it.you ? '#c98d6c' : '#9a7a6a';
    ctx.strokeStyle = sel ? '#ffffff' : '#f2c9a8';
    const d = dirFrom(p.yaw, 0);
    if (p.posture === 'lying') {
      const L = p.height, corners = rectCorners([p.x, p.z], [0.24, L / 2 - 0.1], p.yaw);
      ctx.beginPath(); corners.forEach((q, k) => (k ? ctx.lineTo(g.px(q[0]), g.py(q[1])) : ctx.moveTo(g.px(q[0]), g.py(q[1])))); ctx.closePath();
      ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      const hd = [p.x + d[0] * (L / 2 - 0.05), p.z + d[2] * (L / 2 - 0.05)];
      ctx.beginPath(); ctx.arc(g.px(hd[0]), g.py(hd[1]), 0.11 * g.sc, 0, Math.PI * 2); ctx.fillStyle = '#e8b89c'; ctx.fill(); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.ellipse(g.px(p.x), g.py(p.z), 0.24 * g.sc, 0.24 * g.sc, 0, 0, Math.PI * 2); ctx.globalAlpha = 0.85; ctx.fill(); ctx.globalAlpha = 1; ctx.stroke();
      ctx.beginPath(); ctx.arc(g.px(p.x + d[0] * 0.2), g.py(p.z + d[2] * 0.2), 0.08 * g.sc, 0, Math.PI * 2); ctx.fillStyle = '#e8b89c'; ctx.fill();
    }
    label(ctx, g, [p.x, p.z], it.you ? 'You' : (p.name || 'Person'), true);
  }

  rotatable(it) { return it.shape === 'rect' && (it.rot || it.arrow) || it.person; }
  handlePos(it) {
    const yaw = it.person ? it.o.yaw : it.yaw;
    const d = dirFrom(yaw, 0), r = it.person ? (it.o.posture === 'lying' ? it.o.height / 2 + 0.2 : 0.5) : Math.max(it.h[0], it.h[1]) + 0.35;
    return [it.c[0] + d[0] * r, it.c[1] + d[2] * r];
  }

  hit(wx, wz) {
    const items = this.items();
    const tol = 8 / this.geom().sc;
    // handle of the selected thing first
    const selIt = items.find(i => i.id === this.sel);
    if (selIt && this.rotatable(selIt)) {
      const h = this.handlePos(selIt);
      if (Math.hypot(wx - h[0], wz - h[1]) < tol * 1.4) return { it: selIt, handle: true };
    }
    const order = (it) => (it.spot ? -1 : it.person ? 0 : it.o?.type === 'box' ? 3 : it.dashed ? 2 : 1);
    for (const it of [...items].sort((a, b) => order(a) - order(b))) {
      if (it.shape === 'seg') {
        const yaw = wallYaw(it.wall) * Math.PI / 180, n = [Math.sin(yaw), Math.cos(yaw)];
        const c = [(it.a[0] + it.b[0]) / 2 + n[0] * it.depth / 2, (it.a[1] + it.b[1]) / 2 + n[1] * it.depth / 2];
        const len = Math.hypot(it.b[0] - it.a[0], it.b[1] - it.a[1]);
        if (inRect(wx, wz, c, [len / 2 + tol, it.depth / 2 + tol], wallYaw(it.wall))) return { it };
      } else if (it.shape === 'circle') {
        const dd = Math.hypot(wx - it.c[0], wz - it.c[1]);
        if (dd < it.r + tol) return { it };
      } else if (it.person) {
        const p = it.o;
        const h = p.posture === 'lying' ? [0.3, p.height / 2] : [0.3, 0.3];
        if (inRect(wx, wz, [p.x, p.z], h, p.yaw)) return { it };
      } else if (inRect(wx, wz, it.c, [it.h[0] + tol, it.h[1] + tol], it.yaw || 0)) return { it };
    }
    return null;
  }

  pos(e) { const r = this.cv.getBoundingClientRect(), g = this.geom(); return [g.wx(e.clientX - r.left), g.wz(e.clientY - r.top)]; }

  down(e) {
    if (!this.scen || this.locked) return;
    const [wx, wz] = this.pos(e);
    const h = this.hit(wx, wz);
    if (!h) { this.sel = null; this.onSelect(null); this.draw(); return; }
    this.cv.setPointerCapture(e.pointerId);
    this.sel = h.it.id; this.onSelect(h.it.id);
    const target = h.it.id === '__you' ? this.scen.person : this.scen.objects.find(o => o.id === h.it.id);
    const c = h.it.shape === 'seg' ? null : (h.it.c || [target.x, target.z]);
    this.drag = { target, handle: h.handle, off: c ? [wx - c[0], wz - c[1]] : null, moved: false, it: h.it };
    this.draw();
  }

  move(e) {
    if (!this.drag) {
      const [wx, wz] = this.pos(e); const h = this.hit(wx, wz);
      this.cv.style.cursor = h ? (h.handle ? 'grab' : 'move') : 'default';
      return;
    }
    const [wx, wz] = this.pos(e), R = this.scen.room, t = this.drag.target, it = this.drag.it;
    const t0 = this.cat.types[t.type];
    if (this.drag.handle) {
      const c = it.c || [t.x, t.z];
      let yaw = Math.atan2(wx - c[0], wz - c[1]) * 180 / Math.PI;
      yaw = ((Math.round(yaw / 5) * 5) % 360 + 360) % 360;
      t.yaw = yaw;
    } else if (t0?.mount === 'wall') {
      const cand = [['back', Math.abs(wz)], ['front', Math.abs(R.depth - wz)], ['left', Math.abs(wx)], ['right', Math.abs(R.width - wx)]].sort((a, b) => a[1] - b[1]);
      t.wall = cand[0][0];
      const half = (t.width ?? t.size ?? 0.5) / 2;
      const along = t.wall === 'back' || t.wall === 'front' ? wx : wz;
      const max = t.wall === 'back' || t.wall === 'front' ? R.width : R.depth;
      t.along = round2(clamp(along, half, max - half));
    } else {
      t.x = round2(clamp(wx - this.drag.off[0], 0.05, R.width - 0.05));
      t.z = round2(clamp(wz - this.drag.off[1], 0.05, R.depth - 0.05));
      if (!e.altKey) keepIn(t, this.scen, t === this.scen.person);
    }
    this.drag.moved = true;
    this.draw();
    this.onSelect(this.sel, true);
  }

  up(e) {
    if (!this.drag) return;
    const moved = this.drag.moved; this.drag = null;
    try { this.cv.releasePointerCapture(e.pointerId); } catch { /* not captured */ }
    if (moved) this.onChange();
  }
}

function personShape(p, id, you = false) { return { id, o: p, person: true, you, c: [p.x, p.z], color: COL.person }; }
function wallPt(R, wall, along) {
  return wall === 'back' ? [along, 0] : wall === 'front' ? [along, R.depth] : wall === 'left' ? [0, along] : [R.width, along];
}
function rectCorners(c, h, yawDeg) {
  const a = yawDeg * Math.PI / 180, r = [Math.cos(a), -Math.sin(a)], f = [Math.sin(a), Math.cos(a)];
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => [c[0] + r[0] * h[0] * sx + f[0] * h[1] * sz, c[1] + r[1] * h[0] * sx + f[1] * h[1] * sz]);
}
function inRect(x, z, c, h, yawDeg) {
  const a = yawDeg * Math.PI / 180, dx = x - c[0], dz = z - c[1];
  const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
  return Math.abs(lx) <= h[0] && Math.abs(lz) <= h[1];
}
function arrow(ctx, g, a, b, color) {
  ctx.save(); ctx.setLineDash([]); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(g.px(a[0]), g.py(a[1])); ctx.lineTo(g.px(b[0]), g.py(b[1])); ctx.stroke();
  const ang = Math.atan2(g.py(b[1]) - g.py(a[1]), g.px(b[0]) - g.px(a[0]));
  ctx.beginPath(); ctx.moveTo(g.px(b[0]), g.py(b[1]));
  ctx.lineTo(g.px(b[0]) - 8 * Math.cos(ang - 0.45), g.py(b[1]) - 8 * Math.sin(ang - 0.45));
  ctx.lineTo(g.px(b[0]) - 8 * Math.cos(ang + 0.45), g.py(b[1]) - 8 * Math.sin(ang + 0.45));
  ctx.closePath(); ctx.fill(); ctx.restore();
}
function label(ctx, g, p, text, center = false) {
  ctx.save(); ctx.setLineDash([]); ctx.font = '11px Segoe UI, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(10,12,16,0.65)'; const w = ctx.measureText(text).width + 6;
  ctx.fillRect(g.px(p[0]) - w / 2, g.py(p[1]) - 8, w, 16);
  ctx.fillStyle = '#dfe5ee'; ctx.fillText(text, g.px(p[0]), g.py(p[1]) + (center ? 0 : 0)); ctx.restore();
}
function shortName(o) { return o.name || o.type; }
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round2 = (v) => Math.round(v * 100) / 100;
