// "Set up my bedroom": five short questions, the plan on the side shows the answers as they come,
// and at the end the room is built (Undo brings the old one back).

import { h, fill, button, seg, cards, slider, dialog, icon } from '../ui.js';
import { Plan } from '../plan.js';
import { newId } from '../scenario.js';
import { placeIn } from './things.js';
import { WALLS, WALL_YAW, CLOTHES, COVERS, HUMIDITY } from './words.js';

const FT = 0.3048;
const SIZES = [['small', 'Small', 10 * FT, 10 * FT], ['medium', 'Medium', 12 * FT, 12 * FT], ['large', 'Large', 14 * FT, 16 * FT]];
const BEDS = { twin: ['Twin', 0.97, 1.91], full: ['Full', 1.37, 1.91], queen: ['Queen', 1.52, 2.03], king: ['King', 1.93, 2.03] };
const HAVE = [['box_fan', 'Box fan', 'fan'], ['pedestal_fan', 'Fan on a stand', 'fan'], ['tower_fan', 'Tower fan', 'fan'], ['ceiling_fan', 'Ceiling fan', 'fan'],
  ['window_ac', 'Window AC', 'air'], ['portable_ac', 'Portable AC', 'air'], ['ceiling_vent', 'Central air vent', 'air'], ['window', 'A window I open', 'window'], ['heat_source', 'Gaming PC or TV', 'flame']];

// the room the answers describe
export function buildRoom(cat, A) {
  const scen = { name: A.name || 'My bedroom', room: { width: A.w, depth: A.d, height: A.h, air_temp: A.temp, wall_temp: A.temp, humidity: A.hum }, person: { ...JSON.parse(JSON.stringify(A.person || {})) }, objects: [], sim: { quality: A.quality || 'balanced' } };
  const R = scen.room, [, bw, bl] = BEDS[A.bed], side = A.wall === 'left' || A.wall === 'right';
  const bed = { id: newId(), type: 'box', name: 'Bed', kind: 'bed', y: 0, yaw: side ? 90 : 0, width: bw, depth: bl, height: 0.6,
    x: A.wall === 'left' ? bl / 2 : A.wall === 'right' ? R.width - bl / 2 : R.width / 2, z: A.wall === 'back' ? bl / 2 : A.wall === 'front' ? R.depth - bl / 2 : R.depth / 2 };
  scen.objects.push(bed);
  const head = { back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0] }[A.wall];
  Object.assign(scen.person, { posture: 'lying', activity: 'sleeping', clothing: A.clothing, cover: A.cover, cover_parts: A.cover === 'none' ? (scen.person.cover_parts || 'legs') : (scen.person.cover_parts || 'torso_legs'),
    x: +(bed.x - head[0] * 0.12).toFixed(2), z: +(bed.z - head[1] * 0.12).toFixed(2), yaw: WALL_YAW[A.wall] });
  const opposite = { back: 'front', front: 'back', left: 'right', right: 'left' }[A.wall];
  scen.objects.push({ ...placeIn(cat, scen, 'door', { wall: opposite }), open: A.door === 'open' });
  for (const type of ['window', 'window_ac', 'ceiling_vent', 'ceiling_fan', 'heat_source', 'portable_ac', 'box_fan', 'pedestal_fan', 'tower_fan']) {
    if (!A.have.has(type)) continue;
    const o = placeIn(cat, scen, type, type === 'window' || type === 'window_ac' ? { wall: A.wall === 'left' || A.wall === 'right' ? 'back' : 'left' } : {});
    if (type === 'heat_source') { o.name = 'Gaming PC'; o.power = 350; [o.x, o.z] = farCorner(scen); }
    scen.objects.push(o);
  }
  return scen;
}
function farCorner(scen) {
  const R = scen.room, p = scen.person, c = [[0.45, 0.45], [R.width - 0.45, 0.45], [0.45, R.depth - 0.45], [R.width - 0.45, R.depth - 0.45]];
  return c.sort((a, b) => Math.hypot(b[0] - p.x, b[1] - p.z) - Math.hypot(a[0] - p.x, a[1] - p.z))[0].map(v => +v.toFixed(2));
}

export function setupBedroom(app) {
  const S = app.S, cur = S.scen, u = app.units(), bedNow = cur.objects.find(o => o.type === 'box' && o.kind === 'bed');
  const A = { w: cur.room.width, d: cur.room.depth, h: cur.room.height, temp: cur.room.air_temp, hum: cur.room.humidity, name: cur.name === 'My room' ? 'My bedroom' : cur.name, quality: cur.sim.quality, person: cur.person,
    bed: bedNow ? Object.entries(BEDS).sort((a, b) => Math.abs(a[1][1] - Math.min(bedNow.width, bedNow.depth)) - Math.abs(b[1][1] - Math.min(bedNow.width, bedNow.depth)))[0][0] : 'queen',
    wall: { 180: 'back', 0: 'front', 270: 'left', 90: 'right' }[cur.person.yaw] || 'back', have: new Set(cur.objects.map(o => o.type).filter(t => HAVE.some(x => x[0] === t))), door: cur.objects.some(o => o.type === 'door' && o.open) ? 'open' : 'closed',
    clothing: cur.person.clothing, cover: cur.person.posture === 'lying' ? cur.person.cover : 'sheet' };
  if (!A.have.size) A.have.add('box_fan');
  const canvas = h('canvas', { class: 'setup-plan' }), plan = new Plan(canvas, S.cat, { onSelect: () => {}, onChange: () => {} }); plan.locked = true; plan.units = u;
  const body = h('div', { class: 'setup-q' }), count = h('span', { class: 'hint' }), nav = h('div', { class: 'btns' });
  const show = () => plan.set(buildRoom(S.cat, A));
  const steps = [
    ['How big is your bedroom?', () => [cards(SIZES.map(([k, t, w, d]) => [k, t, 'place', `${app.len(w)} by ${app.len(d)}`]), SIZES.find(s => Math.abs(s[2] - A.w) < 0.05 && Math.abs(s[3] - A.d) < 0.05)?.[0] ?? null, (k) => { const s = SIZES.find(x => x[0] === k); A.w = s[2]; A.d = s[3]; draw(); }, { cols: 3, label: 'Size' }),
      slider({ label: 'Width', value: A.w, min: 2, max: 8, lo: 1.5, hi: 12, kind: 'len', units: u, set: (v) => { A.w = v; show(); } }),
      slider({ label: 'Length', value: A.d, min: 2, max: 8, lo: 1.5, hi: 12, kind: 'len', units: u, set: (v) => { A.d = v; show(); } }),
      h('h3', {}, 'Ceiling'), seg([[2.44, u === 'us' ? '8 ft' : '2.4 m'], [2.74, u === 'us' ? '9 ft' : '2.7 m'], [3.05, u === 'us' ? '10 ft' : '3 m']], [2.44, 2.74, 3.05].find(v => Math.abs(v - A.h) < 0.05) ?? null, (v) => { A.h = v; show(); }, { label: 'Ceiling' })]],
    ['Your bed', () => [seg(Object.entries(BEDS).map(([k, [t]]) => [k, t]), A.bed, (v) => { A.bed = v; show(); }, { label: 'Bed size' }),
      h('h3', {}, 'The head of the bed is against the'), seg(WALLS, A.wall, (v) => { A.wall = v; show(); }, { label: 'Head of the bed', wrap: true }),
      h('p', { class: 'hint' }, 'Back wall is at the top of the plan. You can move everything later by dragging it.')]],
    ['What do you have?', () => [h('p', { class: 'hint' }, 'Pick all that you have or want to try. Click again to take it off.'),
      h('div', { class: 'cards', style: '--cols:3' }, HAVE.map(([k, t, pic]) => { const b = h('button', { type: 'button', class: 'card' + (A.have.has(k) ? ' on' : ''), 'aria-pressed': A.have.has(k), onclick: () => { A.have.has(k) ? A.have.delete(k) : A.have.add(k); b.classList.toggle('on', A.have.has(k)); b.setAttribute('aria-pressed', A.have.has(k)); show(); } }, h('span', { class: 'card-icon' }, icon(pic, 22)), h('b', {}, t)); return b; })),
      h('h3', {}, 'The door'), seg([['closed', 'Closed'], ['open', 'Open']], A.door, (v) => { A.door = v; show(); }, { label: 'Door' })]],
    ['How warm is it at night?', () => [slider({ label: 'In the room', value: A.temp, min: 15, max: 35, lo: 5, hi: 45, kind: 'temp', units: u, ends: ['Cool', 'Hot'], set: (v) => { A.temp = v; } }),
      h('h3', {}, 'How humid'), seg(HUMIDITY.map(([v, t]) => [v, t]), HUMIDITY.find(x => Math.abs(x[0] - A.hum) < 0.5)?.[0] ?? null, (v) => { A.hum = v; }, { label: 'How humid' }),
      h('p', { class: 'hint' }, 'Guess if you are not sure. A summer night upstairs is often 78 to 82°F and humid.')]],
    ['How do you sleep?', () => [h('h3', {}, 'Wearing'), seg(CLOTHES.map(([k, t]) => [k, t]), A.clothing, (v) => { A.clothing = v; }, { label: 'Wearing', wrap: true }),
      h('h3', {}, 'Covered by'), seg(COVERS, A.cover, (v) => { A.cover = v; }, { label: 'Covered by', wrap: true })]],
  ];
  let i = 0;
  const draw = () => {
    fill(body, h('h3', { class: 'q' }, steps[i][0]), steps[i][1]()); count.textContent = `${i + 1} of ${steps.length}`; show();
    fill(nav, count, i ? button('Back', () => { i--; draw(); }, { pic: 'back' }) : null, i < steps.length - 1 ? button('Next', () => { i++; draw(); }, { look: 'go', pic: 'next' }) : button('Build my room', finish, { look: 'go', pic: 'check', id: 'btnBuild' }));
  };
  const finish = () => {
    close(); app.saw('setup'); app.setRoom(buildRoom(S.cat, A), 'Built your bedroom. Drag anything on the plan to put it where it really is.'); app.step('feel');
  };
  const close = dialog('Set up my bedroom', { wide: true }, h('div', { class: 'setup' }, h('div', {}, body, nav), h('div', { class: 'setup-side' }, canvas, h('p', { class: 'hint' }, 'From above. Back wall at the top.'))));
  draw();
}
