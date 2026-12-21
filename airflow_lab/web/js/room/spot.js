// Step 3: the best spot for a fan. The app puts the fan in several spots around you, works out the
// air for each one from still air (a real simulation every time, all of the same length), and ranks
// them: driest first, then the most breeze. Nothing moves for good until you press "Put it there".

import { $, h, fill, button, seg, more, icon, toast } from '../ui.js';
import { dirFrom } from '../scenario.js';
import { aimAt, blocked } from './things.js';
import { feel, levelOf, thingName, PART_NAMES } from './words.js';

const MOVABLE = ['box_fan', 'pedestal_fan', 'desk_fan', 'tower_fan', 'portable_ac'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), r2 = (v) => Math.round(v * 100) / 100;
let seconds = 30;

export const spotBusy = () => !!window.room?.S.spot?.running;

// which wall a direction points to, in words
const towards = ([x, z]) => (Math.abs(x) > Math.abs(z) ? (x > 0 ? 'right wall side' : 'left wall side') : (z > 0 ? 'front wall side' : 'back wall side'));
function bedOf(scen, p) {
  for (const b of scen.objects) {
    if (b.type !== 'box' || !['bed', 'couch'].includes(b.kind)) continue;
    const a = (b.yaw || 0) * Math.PI / 180, dx = p.x - b.x, dz = p.z - b.z, lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a);
    if (Math.abs(lx) <= b.width / 2 && Math.abs(lz) <= b.depth / 2) return Math.abs(Math.cos((p.yaw - b.yaw) * Math.PI / 180)) > 0.7 ? { L: b.depth, B: b.width } : { L: b.width, B: b.depth };
  }
  return null;
}
// the spots to try: where it is now, then around you
export function spotsFor(scen, fan) {
  const R = scen.room, p = scen.person, out = [];
  const add = (name, x, z, keep = false) => {
    x = clamp(x, 0.25, R.width - 0.25); z = clamp(z, 0.25, R.depth - 0.25);
    if (!keep && (blocked(scen, x, z, 0.12) || out.some(c => Math.hypot(c.x - x, c.z - z) < 0.4))) return;
    out.push({ name, x: r2(x), z: r2(z), keep });
  };
  add('Where it is now', fan.x, fan.z, true);
  const hd = dirFrom(p.yaw || 0), head = [hd[0], hd[2]], foot = [-head[0], -head[1]], side = [head[1], -head[0]], other = [-side[0], -side[1]];
  const at = (a, da, b = [0, 0], db = 0) => [p.x + a[0] * da + b[0] * db, p.z + a[1] * da + b[1] * db];
  if (p.posture === 'lying') {
    const { L, B } = bedOf(scen, p) || { L: 1.95, B: 0.9 };
    add('At the foot of the bed', ...at(foot, L / 2 + 0.5));
    add(`Beside the bed, ${towards(side)}`, ...at(side, B / 2 + 0.45));
    add(`Beside the bed, ${towards(other)}`, ...at(other, B / 2 + 0.45));
    add(`Foot corner, ${towards(side)}`, ...at(foot, L / 2 + 0.3, side, B / 2 + 0.35));
    add(`Foot corner, ${towards(other)}`, ...at(foot, L / 2 + 0.3, other, B / 2 + 0.35));
    add('Behind your head', ...at(head, L / 2 + 0.35));
  } else {
    const face = head;  // sitting or standing: yaw is where you face
    add('In front of you', ...at(face, 1.3)); add('To one side', ...at(side, 1.2)); add('To the other side', ...at(other, 1.2));
    add('In front, to one side', ...at(face, 1.0, side, 0.9)); add('In front, to the other side', ...at(face, 1.0, other, 0.9)); add('Behind you', ...at(foot, 1.2));
  }
  return out;
}

function movable(S) { return S.scen.objects.filter(o => MOVABLE.includes(o.type)); }
// how far from comfortable: the sweat level, and for "too cool" how much too cool (dry but cold is not best)
const badness = (y) => (y.level === 0 ? 0.15 + Math.min(0.5, Math.max(0, -y.sweat_needed_w - 15) / 200) : y.wettedness);
const rank = (list) => [...list].filter(c => c.result).sort((a, b) => {
  const A = a.result.you, B = b.result.you, d = badness(A) - badness(B);
  if (Math.abs(d) > 0.005) return d;
  return A.level === 0 ? A.air_speed_at_skin - B.air_speed_at_skin : B.air_speed_at_skin - A.air_speed_at_skin;  // too cool: less wind; otherwise more breeze
});

async function run(app) {
  if (app.S.spot?.running) return;  // a second click while it runs
  const S = app.S, sp = S.spot, fan = S.scen.objects.find(o => o.id === sp.fanId); if (!fan || !S.solver) { toast('Wait a moment: the room is still being set up.'); return; }
  const secs = S.testSeconds || seconds;  // testSeconds: only for automatic tests on slow machines
  sp.spots = spotsFor(S.scen, fan); sp.original = { x: fan.x, z: fan.z, yaw: fan.yaw, pitch: fan.pitch }; sp.running = true; sp.done = false; sp.seconds = secs;
  document.body.classList.add('busy-spot'); S.plan.locked = true; renderSpot(app); app.renderRunLine();
  for (let i = 0; i < sp.spots.length; i++) {
    if (S.spot !== sp || !sp.running) return;
    const c = sp.spots[i]; sp.i = i; sp.say = `Trying spot ${i + 1} of ${sp.spots.length}`;
    fan.x = c.x; fan.z = c.z;
    if (c.keep) { fan.yaw = sp.original.yaw; if ('pitch' in fan) fan.pitch = sp.original.pitch; } else aimAt(fan, S.scen.person);
    c.yaw = fan.yaw; c.pitch = fan.pitch;
    S.plan.set(S.scen); app.rebuild();
    const r = await new Promise((done) => { if (!app.startMeasure({ seconds: secs, average: secs / 3, label: c.name, onDone: done, onStop: () => done(null) })) done(null); });
    if (!r || S.spot !== sp) return;
    c.result = r; renderSpot(app);
  }
  restore(app, sp); sp.running = false; sp.done = true; sp.say = '';
  document.body.classList.remove('busy-spot'); S.plan.locked = false;
  app.renderRunLine(); renderSpot(app);
}
function restore(app, sp) {
  const fan = app.S.scen.objects.find(o => o.id === sp.fanId); if (!fan || !sp.original) return;
  Object.assign(fan, sp.original); if (!('pitch' in sp.original) || sp.original.pitch === undefined) delete fan.pitch;
  app.S.plan.set(app.S.scen); app.rebuild();
}
export function stopSpots(app, why = 'stopped') {
  const S = app.S, sp = S.spot; if (!sp?.running) return;
  sp.running = false; sp.stopped = why;
  if (S.measure) app.cancelMeasure(why);
  restore(app, sp);
  document.body.classList.remove('busy-spot'); S.plan.locked = false;
  app.renderRunLine(); if (S.step === 'spot') renderSpot(app);
}
function putThere(app, c) {
  const S = app.S, fan = S.spot && S.scen.objects.find(o => o.id === S.spot.fanId); if (!fan) return;
  fan.x = c.x; fan.z = c.z; fan.yaw = c.yaw; if (c.pitch !== undefined && 'pitch' in fan) fan.pitch = c.pitch;
  const name = thingName(fan); S.spot = null; app.changed('spot');
  toast(`Moved the ${name.toLowerCase()} there. Undo puts it back.`, { action: ['Undo', app.undo] });
}

// what a result says, in a few words
function says(c) {
  const y = c.result.you, felt = y.parts.filter(p => p.exposed > 0.005 && feel(p.speed)[2] >= 2).map(p => (PART_NAMES[p.name] || p.name).toLowerCase());
  return `${levelOf(y)[0]}, ${feel(y.air_speed_at_skin)[0].toLowerCase()}${felt.length ? ` on your ${felt.join(', ')}` : ''}`;
}

let shownAt = 0;
export function renderSpot(app, { live = false } = {}) {
  const S = app.S, box = $('#left'); if (!box || S.step !== 'spot') return;
  if (live) { if (performance.now() - shownAt < 900) return; const list = $('#spotList'); if (list) fill(list, spotItems(app)); shownAt = performance.now(); return; }
  shownAt = performance.now();
  const fans = movable(S), sp = S.spot;
  if (sp && !fans.some(f => f.id === sp.fanId)) S.spot = null;
  const head = h('div', { class: 'about' }, h('h2', {}, 'Best spot for a fan'), h('p', { class: 'hint' }, 'The app puts your fan in several spots around you, works out the air for each one, and tells you where you feel best: dry, and not too cool. Every spot gets the same fair test from still air.'));
  if (!fans.length) {
    fill(box, head, h('div', { class: 'stack' }, h('p', {}, 'There is no fan in the room that stands on the floor yet. Add one; it goes next to you and blows at you.'),
      ['box_fan', 'pedestal_fan', 'tower_fan'].map(t => button(`Add a ${S.cat.types[t].label.toLowerCase()}`, () => { app.add(t); }, { pic: 'plus', wide: true }))));
    return;
  }
  if (!S.spot) S.spot = { fanId: fans[0].id, spots: null };
  const cur = S.spot, fan = fans.find(f => f.id === cur.fanId), n = spotsFor(S.scen, fan).length;
  const est = S.rate > 0.01 ? Math.round(n * seconds / S.rate / 60) : null;
  const ranked = cur.done ? rank(cur.spots) : [];
  const best = ranked[0], here = cur.done ? cur.spots.find(c => c.keep) : null;
  fill(box, head,
    h('div', { class: 'stack' },
      fans.length > 1 ? [h('h3', {}, 'Which fan'), seg(fans.map(f => [f.id, thingName(f)]), cur.fanId, (v) => { if (cur.running) return; S.spot = { fanId: v }; renderSpot(app); }, { label: 'Which fan', wrap: true })] : h('p', {}, `Your fan: ${thingName(fan)}.`),
      cur.running ? h('p', { class: 'say' }, h('span', { class: 'spinner' }), ` ${cur.say}. You can watch it move on the plan.`)
        : cur.done && best ? [
          h('div', { class: 'verdict', style: `--c:${levelOf(best.result.you)[1]}` }, h('b', {}, best.keep ? 'It is already in the best spot' : `Best: ${best.name.toLowerCase()}`), h('span', {}, says(best) + '.')),
          levelOf(best.result.you)[0] === 'Too cool' ? h('p', { class: 'hint' }, 'You are cool everywhere. Turning the fan down or off is fine too.') : null,
          best.keep ? null : h('div', { class: 'btns' }, button('Put it there', () => putThere(app, best), { look: 'go', pic: 'check', id: 'btnPutThere' }), button('Keep it where it was', () => { S.spot = null; renderSpot(app); }, { look: 'line' })),
          here && !best.keep ? h('p', { class: 'hint' }, `Where it is now: ${says(here)}.`) : null]
          : [h('p', {}, `It tries ${n} spots${est !== null ? `, about ${est < 1 ? 'a minute' : `${est} minute${est === 1 ? '' : 's'}`} on this PC` : ''}. The fan comes back to where it was at the end; you choose whether to move it.`),
            more('roomspot', () => [seg([[20, 'Quick', null, '20 seconds of air each'], [30, 'Normal', null, '30 seconds of air each'], [60, 'Careful', null, '60 seconds of air each']], seconds, (v) => { seconds = v; renderSpot(app); }, { label: 'How long for each spot' })], 'How careful'),
            cur.stopped ? h('p', { class: 'hint' }, `Stopped (${cur.stopped}). Nothing was moved.`) : null,
            button('Find the best spot', () => { cur.stopped = null; run(app); }, { look: 'go', pic: 'target', id: 'btnFindSpot', wide: true })]),
    cur.spots ? h('div', { class: 'stack' }, h('h3', {}, cur.done ? 'All spots, best first' : 'Spots'), h('ul', { class: 'spot-list', id: 'spotList' }, spotItems(app))) : null);
}
function spotItems(app) {
  const sp = app.S.spot; if (!sp?.spots) return [];
  const list = sp.done ? [...rank(sp.spots), ...sp.spots.filter(c => !c.result)] : sp.spots;
  return list.map((c, k) => {
    const busy = sp.running && sp.spots.indexOf(c) === sp.i;
    return h('li', { class: busy ? 'busy' : c.result ? 'done' : '' }, h('span', { class: 'n' }, sp.done && c.result ? String(k + 1) : busy ? h('span', { class: 'spinner' }) : c.result ? icon('check', 16) : '·'),
      h('span', {}, h('b', {}, c.name), h('small', {}, c.result ? says(c) : busy ? 'Working it out...' : 'Waiting')),
      sp.done && c.result && !c.keep ? button('Put it here', () => putThere(app, c), { small: true, look: 'line' }) : null);
  });
}
