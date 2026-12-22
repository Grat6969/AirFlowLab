// My room, right side under the floor plan: what is in the room, what each thing is set to,
// and adding more. New things land in a sensible spot (fans already blow at you).

import { $, h, fill, button, seg, cards, toggle, slider, text, more, pageHead, icon, dialog } from '../ui.js';
import { newId, dirFrom } from '../scenario.js';
import { TYPES, GROUPS, thingName, typeName, WALLS, WALL_YAW, KINDS, POSTURES, ACTIVITIES, SETTINGS, WATTS, feel } from './words.js';

const FLOOR_FANS = ['box_fan', 'pedestal_fan', 'desk_fan', 'tower_fan', 'portable_ac'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r2 = (v) => Math.round(v * 100) / 100;
const norm = (d) => ((Math.round(d) % 360) + 360) % 360;

// ---------- where things go ----------
// the point to blow at: your chest
export function chestOf(p) {
  const head = dirFrom(p.yaw || 0), y = p.posture === 'lying' ? 0.75 : p.posture === 'sitting' ? 1.0 : 1.3;
  return p.posture === 'lying' ? [p.x + head[0] * 0.25, y, p.z + head[2] * 0.25] : [p.x, y, p.z];
}
// turn (and tilt) a thing so it blows at you
export function aimAt(o, p) {
  const c = chestOf(p), dx = c[0] - o.x, dz = c[2] - o.z, dist = Math.max(0.3, Math.hypot(dx, dz));
  o.yaw = norm(Math.atan2(dx, dz) * 180 / Math.PI);
  if ('pitch' in o && o.y != null && o.type !== 'tower_fan') o.pitch = clamp(Math.round(Math.atan2(c[1] - o.y, dist) * 180 / Math.PI / 5) * 5, -60, 60);
  return o;
}
// furniture and warm things take up floor
export function blocked(scen, x, z, pad = 0.15) {
  for (const b of scen.objects) {
    if (b.type !== 'box' && b.type !== 'heat_source') continue;
    const a = (b.yaw || 0) * Math.PI / 180, dx = x - b.x, dz = z - b.z;
    const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
    if (Math.abs(lx) < b.width / 2 + pad && Math.abs(lz) < b.depth / 2 + pad) return true;
  }
  return false;
}
// the closest free floor spot around a point, at about `dist` from it, preferring the middle of the room
export function freeSpot(scen, [cx, cz], dist = 1.2, margin = 0.3) {
  const R = scen.room, mid = [R.width / 2, R.depth / 2]; let best = null;
  for (let ring = 0; ring < 4; ring++) for (let k = 0; k < 16; k++) {
    const a = k / 16 * Math.PI * 2, d = dist + ring * 0.35, x = cx + Math.sin(a) * d, z = cz + Math.cos(a) * d;
    if (x < margin || z < margin || x > R.width - margin || z > R.depth - margin || blocked(scen, x, z) || scen.objects.some(o => FLOOR_FANS.includes(o.type) && Math.hypot(o.x - x, o.z - z) < 0.55)) continue;
    const score = ring * 10 + Math.hypot(x - mid[0], z - mid[1]);
    if (!best || score < best[2]) best = [x, z, score];
  }
  return best ? [r2(best[0]), r2(best[1])] : [r2(clamp(cx + dist, margin, R.width - margin)), r2(clamp(cz, margin, R.depth - margin))];
}
const wallLen = (R, w) => (w === 'back' || w === 'front' ? R.width : R.depth);
// a wall with room for something `len` wide: the emptiest one, preferring `order`
function freeWall(scen, len, order = ['left', 'right', 'back', 'front']) {
  const R = scen.room; let best = null;
  for (const w of order) {
    const taken = scen.objects.filter(o => o.wall === w).map(o => [o.along - (o.width ?? o.size ?? 0.5) / 2, o.along + (o.width ?? o.size ?? 0.5) / 2]);
    const L = wallLen(R, w);
    for (let at = len / 2 + 0.2; at <= L - len / 2 - 0.2; at += 0.1) {
      if (taken.some(([a, b]) => at + len / 2 > a - 0.15 && at - len / 2 < b + 0.15)) continue;
      const score = taken.length * 10 + Math.abs(at - L / 2);
      if (!best || score < best[2]) best = [w, at, score];
    }
  }
  return best ? { wall: best[0], along: r2(best[1]) } : { wall: order[0], along: r2(wallLen(R, order[0]) / 2) };
}

export const placeNew = (app, type, opts = {}) => placeIn(app.S.cat, app.S.scen, type, opts);
export function placeIn(cat, scen, type, { at = null, wall = null } = {}) {
  const R = scen.room, t = cat.types[type], me = scen.person;
  const o = { id: newId(), type, ...JSON.parse(JSON.stringify(t.defaults)), name: t.defaults.name || TYPES[type]?.[0] || t.label };
  if (type === 'box') o.name = 'Furniture';
  if (type === 'spot') { const n = scen.objects.filter(q => q.type === 'spot').length; Object.assign(o, { x: r2(R.width / 2), z: r2(R.depth / 2), y: Math.min(1.2, r2(R.height / 2)), name: n ? `Spot ${n + 1}` : o.name }); return o; }
  if (t.mount === 'wall') Object.assign(o, freeWall(scen, o.width ?? o.size ?? 0.8, wall ? [wall] : type === 'door' ? ['front', 'back', 'left', 'right'] : type === 'minisplit' ? ['back', 'left', 'right', 'front'] : ['left', 'right', 'back', 'front']));
  else if (type === 'ceiling_fan') { o.x = r2(R.width / 2); o.z = r2(R.depth / 2); }
  else if (type === 'ceiling_vent') { o.x = r2(R.width / 2); o.z = r2(Math.min(R.depth / 2, 1)); }
  else if (type === 'floor_vent') { o.x = r2(R.width / 3); o.z = 0.2; }
  else if (FLOOR_FANS.includes(type)) { [o.x, o.z] = at || freeSpot(scen, [me.x, me.z], type === 'desk_fan' ? 0.9 : 1.3); aimAt(o, me); }
  else if (type === 'person') { const side = dirFrom((me.yaw || 0) + 90); o.x = r2(clamp(me.x + side[0] * 0.7, 0.3, R.width - 0.3)); o.z = r2(clamp(me.z + side[2] * 0.7, 0.3, R.depth - 0.3)); o.yaw = me.yaw; o.posture = me.posture; }
  else { [o.x, o.z] = at || freeSpot(scen, [R.width / 2, R.depth / 2], 0, 0.3 + Math.max(o.width || 0, o.depth || 0) / 2); }
  if (o.x != null) { o.x = clamp(o.x, 0.05, R.width - 0.05); o.z = clamp(o.z, 0.05, R.depth - 0.05); }
  return o;
}

// ---------- the list ----------
function lineOf(app, o) {
  const T = app.S.cat.types[o.type];
  if (T.speeds) return `${SETTINGS.find(s => s[0] === o.setting)?.[1] || o.setting}${o.temp != null ? `, ${app.temp(o.temp)}` : ''}${o.oscillate ? ', turning' : ''}`;
  if (o.type === 'window') return `${Math.round(o.open_fraction * 100)}% open, ${app.temp(o.outdoor_temp)} outside`;
  if (o.type === 'door') return o.open ? 'Open' : 'Closed';
  if (o.type === 'heat_source') return `${Math.round(o.power)} W`;
  if (o.type === 'box') return `${app.len(o.width)} by ${app.len(o.depth)}`;
  if (o.type === 'person') return POSTURES.find(p => p[0] === o.posture)?.[1] || '';
  if (o.type === 'spot') { const n = app.S.spotNow[o.id]; return n ? `${app.speed(n.speed)}, ${app.temp(n.temp)}` : '...'; }
  return '';
}

export function renderRight(app, { valuesOnly = false } = {}) {
  const S = app.S, box = $('#things'); if (!box || !S.scen) return;
  if (valuesOnly && box._put) { for (const f of box._put) f(); return; }
  box._put = [];
  const sel = S.sel === '__you' ? S.scen.person : S.scen.objects.find(o => o.id === S.sel);
  if (!sel) {
    const li = (id, pic, name, line, on) => h('li', { tabIndex: 0, class: on ? 'sel' : '', onclick: () => app.select(id), onkeydown: (e) => { if (e.key === 'Enter') app.select(id); } }, h('span', { class: 'li-pic' }, icon(pic, 20)), h('span', {}, name), h('span', { class: 't' }, line));
    fill(box,
      button('Add something', () => addDialog(app), { pic: 'plus', wide: true, id: 'btnAddRoomThing' }),
      h('ul', { class: 'thing-list', id: 'thingList', 'aria-label': 'In the room' },
        li('__you', 'person', 'You', POSTURES.find(p => p[0] === S.scen.person.posture)?.[1] || ''),
        S.scen.objects.map(o => li(o.id, o.type === 'box' && !['bed', 'couch'].includes(o.kind) ? 'cube' : TYPES[o.type]?.[2] || 'cube', thingName(o), lineOf(app, o)))),
      S.scen.objects.length ? h('p', { class: 'hint' }, 'Click a thing to change it. Drag it in the picture or on the plan to move it.') : h('p', { class: 'hint' }, 'Nothing in the room yet. Add a fan, a bed, a window or an AC, or use Set up my bedroom on the left.'));
    { const li = [...$('#thingList').children]; S.scen.objects.forEach((o, i) => { if (o.type === 'spot') box._put.push(() => { const e = li[i + 1]?.querySelector('.t'), now = S.scen.objects.find(q => q.id === o.id); if (e && now) e.textContent = lineOf(app, now); }); }); }
    return;
  }
  fill(box, pageHead(sel === S.scen.person ? 'You' : thingName(sel), () => app.select(null), { up: 'Back to the list' }), sel === S.scen.person ? youPanel(app, box) : inspector(app, sel, box));
}

// ---------- one thing ----------
function inspector(app, o, box) {
  const S = app.S, R = S.scen.room, T = S.cat.types[o.type], F = new Set(T.fields), u = app.units(), me = S.scen.person;
  const put = (k, v, sliding) => { o[k] = v; if (o.type === 'spot') app.spotMoved(o.id); if (sliding) { S.plan.draw(); app.mouse?.draw(); } else app.changed('inspector'); };
  const live = (el, get) => { box._put.push(() => el.put?.(get())); return el; };
  if (o.type === 'spot') { // what the air does there, live
    const big = h('b', {}), small = h('span', {}), tell = () => { const n = S.spotNow[o.id]; big.textContent = n ? app.speed(n.speed) : '...'; small.textContent = n ? `${feel(n.speed)[0]}, ${app.temp(n.temp, 1)}` : 'The air needs a moment'; }; tell(); box._put.push(tell);
    return [h('div', { class: 'reading' }, big, small), h('p', { class: 'hint' }, 'Drag it in the picture to where you want to know it. The arrow lifts it. It shows the last second or two of air.'),
      live(slider({ label: 'Height off the floor', value: o.y, min: 0, max: R.height - 0.05, kind: 'len', units: u, ends: ['floor', 'ceiling'], set: (v, s) => put('y', v, s) }), () => o.y),
      more('roomthing', () => [live(slider({ label: 'From the left wall', value: o.x, min: 0, max: R.width, kind: 'len', units: u, set: (v, s) => put('x', v, s) }), () => o.x), live(slider({ label: 'From the back wall', value: o.z, min: 0, max: R.depth, kind: 'len', units: u, set: (v, s) => put('z', v, s) }), () => o.z), text('Name', o.name || '', (v) => { o.name = v.trim() || 'Air here'; app.renamed(); app.mouse?.draw(); }, { max: 40 })], 'More options'),
      h('div', { class: 'btns' }, button('Move it', () => app.mouse?.carry(o.id), { pic: 'target', title: 'It hangs on the mouse until you click where it goes' }), button('Another one', () => app.add('spot'), { pic: 'plus' }), button('Take out', () => app.remove(o.id), { pic: 'trash' }))];
  }
  const len = (k, label, min, max, extra = {}) => F.has(k) ? live(slider({ label, value: o[k], min, max, lo: 0.02, hi: 30, kind: 'len', units: u, set: (v, s) => put(k, v, s), ...extra }), () => o[k]) : null;
  const main = [], rest = [];
  // what it does
  if (F.has('setting')) main.push(h('h3', {}, 'How strong'), seg(SETTINGS, o.setting, (v) => { o.speed = null; put('setting', v); }, { label: 'How strong' }));
  if (F.has('temp')) main.push(slider({ label: 'Air coming out', value: o.temp, min: 5, max: 30, lo: 0, hi: 40, kind: 'temp', units: u, ends: ['Cold', 'Cool'], set: (v, s) => put('temp', v, s) }));
  if (F.has('direction')) main.push(seg([['down', 'Blows down', null, 'Summer: you feel a breeze'], ['up', 'Pulls air up', null, 'Winter: mixes the air without a breeze']], o.direction, (v) => put('direction', v), { label: 'Direction' }));
  if (F.has('mode')) main.push(seg([['intake', 'Blows air in'], ['exhaust', 'Blows air out']], o.mode, (v) => put('mode', v), { label: 'Which way' }));
  if (F.has('open')) main.push(toggle('Open', o.open, (v) => put('open', v)));
  if (F.has('open_fraction')) main.push(slider({ label: 'How far open', value: o.open_fraction, min: 0.05, max: 1, kind: 'percent', ends: ['A crack', 'All the way'], set: (v, s) => put('open_fraction', v, s) }));
  if (F.has('outdoor_temp')) main.push(slider({ label: 'Outside temperature', value: o.outdoor_temp, min: -10, max: 45, kind: 'temp', units: u, set: (v, s) => put('outdoor_temp', v, s) }));
  if (F.has('hallway_temp')) main.push(slider({ label: 'Temperature on the other side', value: o.hallway_temp, min: 0, max: 45, kind: 'temp', units: u, set: (v, s) => put('hallway_temp', v, s) }));
  if (F.has('power')) main.push(slider({ label: 'Heat it gives off', value: o.power, min: 0, max: 2000, lo: 0, hi: 3000, step: 10, kind: 'watts', curve: 2, set: (v, s) => put('power', v, s) }), seg(WATTS.map(([w, t]) => [w, t]), o.power, (v) => put('power', v), { label: 'Examples', wrap: true }));
  if (F.has('kind')) main.push(h('h3', {}, 'What it is'), seg(Object.entries(KINDS).map(([k, t]) => [k, t]), o.kind, (v) => { if (!o.name || o.name === 'Furniture' || Object.values(KINDS).includes(o.name)) o.name = KINDS[v]; put('kind', v); }, { label: 'Kind', wrap: true }));
  if (o.type === 'person') main.push(seg(POSTURES.map(([k, t]) => [k, t]), o.posture, (v) => put('posture', v), { label: 'Posture' }), h('h3', {}, 'Doing'), seg(ACTIVITIES, o.activity, (v) => put('activity', v), { label: 'Activity', wrap: true }));
  if (F.has('oscillate')) main.push(toggle('Turns side to side', o.oscillate, (v) => put('oscillate', v)), o.oscillate && F.has('osc_angle') ? slider({ label: 'How far it turns', value: o.osc_angle, min: 10, max: 180, step: 5, kind: 'deg', set: (v, s) => put('osc_angle', v, s) }) : null);
  // where it points
  if (F.has('yaw') && o.type !== 'person') {
    const furniture = o.type === 'box' || o.type === 'heat_source';
    if (furniture) rest.push(seg([[0, 'Long side back to front'], [90, 'Long side left to right']], (o.yaw % 180 === 90) ? 90 : 0, (v) => put('yaw', v), { label: 'Turn' }));
    else main.push(h('h3', {}, 'Points'), h('div', { class: 'btns' }, button('Aim at me', () => { aimAt(o, me); app.changed('inspector'); }, { pic: 'target' })), seg(WALLS.map(([w, t]) => [WALL_YAW[w], `To the ${t.toLowerCase()}`]), WALLS.map(([w]) => WALL_YAW[w]).includes(o.yaw) ? o.yaw : null, (v) => put('yaw', v), { label: 'Points toward', wrap: true }));
    rest.push(live(slider({ label: furniture ? 'Turned' : 'Points toward (compass)', value: o.yaw, min: 0, max: 355, step: 5, kind: 'deg', hint: furniture ? null : 'The white dot on the plan does the same: drag it.', set: (v, s) => put('yaw', v, s) }), () => o.yaw));
  }
  if (F.has('pitch')) main.push(slider({ label: 'Tilt', value: o.pitch, min: -60, max: 60, step: 5, kind: 'deg', ends: ['Down', 'Up'], set: (v, s) => put('pitch', v, s) }));
  if (F.has('louver')) main.push(slider({ label: 'Blows', value: o.louver, min: -80, max: 80, step: 5, kind: 'deg', ends: ['Down', 'Up'], set: (v, s) => put('louver', v, s) }));
  // where it is
  if (F.has('wall')) rest.push(h('h3', {}, 'Which wall'), seg(WALLS, o.wall, (v) => { o.along = Math.min(o.along, wallLen(R, v) - 0.2); put('wall', v); }, { label: 'Wall', wrap: true }),
    live(slider({ label: o.wall === 'left' || o.wall === 'right' ? 'From the back corner' : 'From the left corner', value: o.along, min: 0, max: wallLen(R, o.wall), kind: 'len', units: u, set: (v, s) => put('along', v, s) }), () => o.along));
  if (F.has('x')) rest.push(h('h3', {}, 'Where it is'), live(slider({ label: 'From the left wall', value: o.x, min: 0, max: R.width, kind: 'len', units: u, set: (v, s) => put('x', v, s) }), () => o.x), live(slider({ label: 'From the back wall', value: o.z, min: 0, max: R.depth, kind: 'len', units: u, set: (v, s) => put('z', v, s) }), () => o.z));
  if (F.has('y')) rest.push(slider({ label: o.type === 'box' || o.type === 'heat_source' ? 'Raised off the floor' : 'Height off the floor', value: o.y, min: 0, max: R.height - 0.1, kind: 'len', units: u, set: (v, s) => put('y', v, s) }));
  if (F.has('drop')) rest.push(slider({ label: 'Hangs down from the ceiling', value: o.drop, min: 0.15, max: 1.2, kind: 'len', units: u, set: (v, s) => put('drop', v, s) }));
  // how big
  rest.push(len('size', 'Size', 0.08, 1.2), len('diameter', 'Blade span', 0.5, 2.2), len('width', 'Width', 0.05, F.has('wall') ? Math.min(4, wallLen(R, o.wall)) : 3), len('height', 'Height', 0.05, Math.min(3, R.height)), len('depth', 'Depth', 0.05, 3), len('length', 'Length', 0.05, 2));
  if (F.has('speed')) rest.push(slider({ label: 'Exact air speed', value: o.speed, min: 0, max: 8, step: 0.1, kind: 'speed', units: u, blank: 'From the setting', auto: S.cat.types[o.type].speeds?.[o.setting] ?? 2, hint: 'Leave empty to use Low, Medium or High.', set: (v, s) => put('speed', v, s) }));
  if (F.has('name') || o.type !== 'box') rest.push(text('Name', o.name || '', (v) => { o.name = v.trim() || typeName(o); app.renamed(); }, { max: 60 }));
  return [h('p', { class: 'hint' }, TYPES[o.type]?.[1] || ''), ...main, more('roomthing', () => rest, 'More options'),
    h('div', { class: 'btns' }, button('Copy', () => { const c = { ...app.clone(o), id: newId() }; if (c.x != null) { [c.x, c.z] = freeSpot(S.scen, [o.x, o.z], 0.6); } else if (c.along != null) c.along = clamp(c.along + (c.width ?? c.size ?? 0.5) + 0.2, 0.2, wallLen(R, c.wall) - 0.2); S.scen.objects.push(c); S.sel = c.id; app.changed('copy'); }, { pic: 'copy' }), button('Take out', () => app.remove(o.id), { pic: 'trash' }))];
}

// ---------- you (the rest of you is on the left, under Your room > You) ----------
function youPanel(app, box) {
  const S = app.S, p = S.scen.person, R = S.scen.room, u = app.units();
  const put = (k, v, sliding) => { p[k] = v; if (sliding) S.plan.draw(); else app.changed('person'); };
  const live = (el, get) => { box._put.push(() => el.put?.(get())); return el; };
  const lying = p.posture === 'lying';
  return [h('p', { class: 'hint' }, 'Drag yourself in the picture or on the plan. The dot turns you.'),
    h('h3', {}, lying ? 'Your head points to' : 'You face'), seg(WALLS.map(([w, t]) => [WALL_YAW[w], t]), WALLS.map(([w]) => WALL_YAW[w]).includes(p.yaw) ? p.yaw : null, (v) => put('yaw', v), { label: lying ? 'Head toward' : 'Facing', wrap: true }),
    more('roomyou', () => [live(slider({ label: 'From the left wall', value: p.x, min: 0, max: R.width, kind: 'len', units: u, set: (v, s) => put('x', v, s) }), () => p.x), live(slider({ label: 'From the back wall', value: p.z, min: 0, max: R.depth, kind: 'len', units: u, set: (v, s) => put('z', v, s) }), () => p.z),
      live(slider({ label: 'Turned (compass)', value: p.yaw, min: 0, max: 355, step: 5, kind: 'deg', set: (v, s) => put('yaw', v, s) }), () => p.yaw)], 'Exact spot'),
    h('div', { class: 'btns' }, button('Change how you sleep, dress and sit', () => app.step('room', 'you'), { pic: 'person' }))];
}

// ---------- adding ----------
export function addDialog(app) {
  const close = dialog('Add something to your room', { wide: true },
    h('p', { class: 'hint' }, 'Pick one. It goes in a sensible spot, fans already blow at you. Then drag it where you want it, in the picture or on the plan.'),
    GROUPS.map(([g, title]) => [h('h3', {}, title), h('div', { class: 'cards', style: '--cols:3' }, Object.entries(TYPES).filter(([, t]) => t[3] === g).map(([type, [name, line, pic]]) => h('button', { type: 'button', class: 'card', onclick: () => { close(); app.add(type); } }, h('span', { class: 'card-icon' }, icon(pic, 24)), h('b', {}, name), h('small', {}, line))))]));
}
void cards;
