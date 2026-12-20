// My room, left side. Step 1 "Your room": the room, you, ready-made rooms. Step 2 "How it feels":
// the answer in plain words (shown once the air had time to settle), fair tests to save and compare.
// Step 3 "Best spot for a fan" is in spot.js.

import { $, h, fill, button, seg, cards, toggle, slider, text, more, pageRow, pageHead, icon, dialog, toast } from '../ui.js';
import { TYPES, POSTURES, ACTIVITIES, CLOTHES, COVERS, COVER_PARTS, QUALITY, HUMIDITY, PART_NAMES, feel, levelOf, LEVELS, thingName } from './words.js';
import { setupBedroom } from './setup.js';
import { renderSpot } from './spot.js';
import { openHelp } from './guide.js';

export const READY_AT = 15;  // seconds of air before the answer is worth showing
const left = () => $('#left');
const humidWord = (v) => HUMIDITY.reduce((a, b) => (Math.abs(b[0] - v) < Math.abs(a[0] - v) ? b : a))[1].toLowerCase();

export function renderLeft(app, { live = false } = {}) {
  const S = app.S; if (!S.scen) return;
  if (S.step === 'spot') { renderSpot(app, { live }); return; }
  if (live) return;
  const keep = left().scrollTop;
  if (S.step === 'feel') fill(left(), feelPage(app));
  else fill(left(), S.page === 'size' ? sizePage(app) : S.page === 'you' ? youPage(app) : S.page === 'ready' ? readyPage(app) : roomPage(app));
  if (S.step === 'feel') fillAnswer(app, { now: true });
  left().scrollTop = S.page ? keep : 0;
}
const page = (app, p) => { app.S.page = p; renderLeft(app); left().scrollTop = 0; };
const back = (app) => h('div', {}, pageHead(app.S.page === 'size' ? 'The room' : app.S.page === 'you' ? 'You' : 'Ready-made rooms', () => page(app, null), { up: 'Back to Your room' }));

// ---------- step 1 ----------
function youLine(app) {
  const p = app.S.scen.person, w = (list, v) => (list.find(x => x[0] === v)?.[1] || v).toLowerCase();
  return [w(POSTURES, p.posture), w(ACTIVITIES, p.activity), `${w(CLOTHES, p.clothing)} clothes`.replace('nothing clothes', 'no clothes'), p.posture === 'lying' ? w(COVERS, p.cover) : null].filter(Boolean).join(', ').replace(/^./, (c) => c.toUpperCase());
}
function roomPage(app) {
  const S = app.S, R = S.scen.room, fresh = !S.scen.objects.length && !app.known('setup');
  return [h('div', { class: 'about' },
    h('input', { type: 'text', class: 'big-text room-name', value: S.scen.name, maxLength: 60, 'aria-label': 'Name of the room', oninput: (e) => { S.scen.name = e.target.value.trim() || 'My room'; app.renamed(); } }),
    h('p', { class: 'hint' }, 'Build your room, then see how the air feels where you sleep or sit. Everything is saved by itself.')),
    fresh ? h('div', { class: 'note' }, h('b', {}, 'New here?'), h('p', {}, 'Answer five questions and the app builds your bedroom: size, bed, fans and AC, how warm it is.'), button('Set up my bedroom', () => setupBedroom(app), { pic: 'wand', look: 'line' })) : null,
    pageRow('place', 'The room', `${app.len(R.width)} by ${app.len(R.depth)}, ${app.temp(R.air_temp)}, ${humidWord(R.humidity)}`, () => page(app, 'size')),
    pageRow('person', 'You', youLine(app), () => page(app, 'you')),
    fresh ? null : pageRow('wand', 'Set up my bedroom', 'Answer a few questions, the app builds it again', () => setupBedroom(app)),
    pageRow('list', 'Ready-made rooms', 'Start from an example', () => page(app, 'ready')),
    pageRow('chat', 'Let Claude help', 'Claude can try setups for you', () => openHelp(app, 'Claude')),
    S.warnings?.length ? h('div', { class: 'note warn' }, h('b', {}, 'Good to know'), S.warnings.map(w => h('p', {}, w))) : null];
}

function sizePage(app) {
  const S = app.S, R = S.scen.room, u = app.units();
  const set = (k, v, sliding) => { R[k] = v; if (sliding) S.plan.set(S.scen); else app.changed('room'); };
  const sameWalls = Math.abs(R.wall_temp - R.air_temp) < 0.05;
  return [back(app), h('div', { class: 'stack' },
    h('p', { class: 'hint' }, 'What hangs on a wall stays on it when the room changes size.'),
    slider({ label: 'Width, left to right', value: R.width, min: 1.5, max: 12, kind: 'len', units: u, set: (v, s) => set('width', v, s) }),
    slider({ label: 'Length, back to front', value: R.depth, min: 1.5, max: 12, kind: 'len', units: u, set: (v, s) => set('depth', v, s) }),
    slider({ label: 'Ceiling height', value: R.height, min: 2, max: 5, kind: 'len', units: u, set: (v, s) => set('height', v, s) }),
    slider({ label: 'How warm the room is', value: R.air_temp, min: 10, max: 40, lo: 5, hi: 45, kind: 'temp', units: u, ends: ['Cool', 'Hot'], set: (v, s) => { if (sameWalls) R.wall_temp = v; set('air_temp', v, s); } }),
    h('h3', {}, 'How humid'), seg(HUMIDITY.map(([v, t]) => [v, t]), HUMIDITY.find(x => Math.abs(x[0] - R.humidity) < 0.5)?.[0] ?? null, (v) => set('humidity', v), { label: 'How humid' }),
    h('p', { class: 'hint' }, 'Humid air dries sweat slower, so you feel hotter.'),
    more('roomsize', () => [
      slider({ label: 'Exact humidity', value: R.humidity, min: 5, max: 100, step: 1, kind: 'plain', show: (v) => `${Math.round(v)}%`, set: (v, s) => set('humidity', v, s) }),
      slider({ label: 'Walls and ceiling', value: R.wall_temp, min: 10, max: 45, lo: 5, hi: 50, kind: 'temp', units: u, hint: sameWalls ? 'Now the same as the air. Warmer walls: a sunny side or a top floor. They warm you even when the air is cool.' : 'Warmer walls warm you even when the air is cool.', set: (v, s) => set('wall_temp', v, s) }),
      h('h3', {}, 'Detail'), cards(QUALITY.map(([k, t, line]) => [k, t, null, line]), S.scen.sim.quality, (v) => { S.scen.sim.quality = v; app.changed('quality'); }, { cols: 2, label: 'Detail' }),
      h('p', { class: 'hint' }, 'Finer detail is more exact around small things like your face, and takes longer. The app makes it coarser by itself when a room is too big for the graphics card.'),
    ], 'More options'))];
}

function youPage(app) {
  const S = app.S, p = S.scen.person, u = app.units();
  const set = (k, v, sliding) => { p[k] = v; if (sliding) S.plan.draw(); else app.changed('person'); };
  return [back(app), h('div', { class: 'stack' },
    cards(POSTURES.map(([k, t, pic]) => [k, t, pic]), p.posture, (v) => set('posture', v), { cols: 3, label: 'How you are' }),
    h('h3', {}, 'Doing'), seg(ACTIVITIES, p.activity, (v) => set('activity', v), { label: 'Doing', wrap: true }),
    h('p', { class: 'hint' }, 'The more you move, the more heat your body makes.'),
    h('h3', {}, 'Wearing'), seg(CLOTHES.map(([k, t, , line]) => [k, t, null, line]), p.clothing, (v) => set('clothing', v), { label: 'Wearing', wrap: true }),
    p.posture === 'lying' ? [h('h3', {}, 'Covered by'), seg(COVERS, p.cover, (v) => set('cover', v), { label: 'Covered by', wrap: true }),
      p.cover !== 'none' ? [h('h3', {}, 'The cover reaches'), seg(COVER_PARTS, p.cover_parts, (v) => set('cover_parts', v), { label: 'Cover reaches', wrap: true })] : null] : null,
    slider({ label: 'How tall you are', value: p.height, min: 1.4, max: 2.1, kind: 'len', units: u, set: (v, s) => set('height', v, s) }),
    h('p', { class: 'hint' }, 'Where you are and which way your head points: drag yourself on the plan, or click You in the list on the right.'))];
}

function readyPage(app) {
  const S = app.S;
  return [back(app), h('p', { class: 'hint', style: 'margin:0 16px 10px' }, 'Opening one replaces your room. Undo brings yours back.'),
    S.presets.length ? h('div', { class: 'stack' }, S.presets.map(p => h('button', { type: 'button', class: 'preset', onclick: () => app.setRoom(p.scenario, `Opened "${p.name}".`) }, h('b', {}, p.name), h('small', {}, p.description)))) : h('p', { class: 'hint' }, 'Loading...')];
}

// ---------- step 2 ----------
function feelPage(app) {
  const S = app.S, fans = S.scen.objects.filter(o => S.cat.types[o.type].speeds).map(thingName);
  const guess = (fans.join(' + ') || 'No fan') + (S.scen.objects.some(o => o.type === 'window' || (o.type === 'door' && o.open)) ? ', window open' : '');
  let label = guess, secs = 40;
  return [h('div', { class: 'about' }, h('h2', {}, 'How it feels'), h('p', { class: 'hint' }, `For you, ${(POSTURES.find(x => x[0] === S.scen.person.posture)?.[1] || '').toLowerCase()}, in ${S.scen.name}. Change anything and the answer follows.`)),
    h('div', { id: 'answer', class: 'answer', 'aria-live': 'polite' }),
    h('div', { class: 'stack' },
      h('h3', {}, 'Save a fair test'), h('p', { class: 'hint' }, 'Starts the air from still, lets it run, and saves how it felt. Do it for each setup you want to compare.'),
      text('Name for this test', guess, (v) => { label = v.trim() || guess; }, { max: 80 }),
      more('roomtest', () => [seg([[20, 'Quick', null, '20 seconds of air'], [40, 'Normal', null, '40 seconds of air'], [180, 'Slow rooms', null, '3 minutes of air, for heat that rises slowly']], secs, (v) => { secs = v; }, { label: 'How long' })], 'How long'),
      button('Test and save', () => { if (!app.startMeasure({ seconds: S.testSeconds || secs, label })) toast('Wait a moment: the room is still being set up.'); }, { pic: 'check', id: 'btnTest', wide: true })),
    savedList(app)];
}

// the answer, filled again every few moments while the air runs
export function fillAnswer(app, { now = false } = {}) {
  const S = app.S, box = $('#answer'); if (!box) return;
  if (!now && box._at && performance.now() - box._at < 900) return; box._at = performance.now();  // once a second is enough to read
  const y = S.live?.you, t = S.live?.time || 0;
  if (!S.solver) { fill(box, h('p', { class: 'hint' }, S.gpu ? 'Setting up the room...' : 'Waiting for the graphics card...')); return; }
  if (!y || t < READY_AT) {
    const f = Math.min(1, t / READY_AT);
    fill(box, h('p', {}, S.running || S.measure ? 'Working it out. The air needs a few seconds to get going.' : 'The air is paused. Press Play under the picture.'), h('div', { class: 'pbar' }, h('div', { style: `width:${(f * 100).toFixed(1)}%` })), h('p', { class: 'hint' }, `${Math.floor(t)} of ${READY_AT} seconds of air`));
    return;
  }
  const [word, color] = levelOf(y), why = (y.verdict || '').split(': ').slice(1).join(': ');
  const covered = (p) => p.exposed < 0.005;
  const parts = y.parts.map(p => [PART_NAMES[p.name] || p.name, covered(p) ? null : feel(p.speed), p]);
  const felt = parts.filter(([, f]) => f && f[2] >= 2).map(([n]) => n.toLowerCase()), barely = parts.some(([, f]) => f && f[2] === 1);
  const sum = felt.length ? `You feel a breeze on your ${felt.length > 1 ? felt.slice(0, -1).join(', ') + ' and ' + felt.at(-1) : felt[0]}.` : barely ? 'You barely feel the air moving.' : "The air around you is still: you won't feel a breeze.";
  const W = Math.min(1, y.wettedness), u = app.units(), oz = u === 'us';
  fill(box,
    h('div', { class: 'verdict', style: `--c:${color}` }, h('b', {}, word), why ? h('span', {}, why.replace(/^./, (c) => c.toUpperCase())) : null),
    h('div', { class: 'gauge', title: `Sweat level ${y.wettedness.toFixed(2)}` }, h('i', { style: `left:${(W * 100).toFixed(1)}%` })),
    h('div', { class: 'gauge-words' }, h('span', {}, 'dry'), h('span', {}, 'clammy'), h('span', {}, 'sweaty'), h('span', {}, 'soaked')),
    h('h3', {}, 'Will you feel the fan?'), h('p', { class: 'say' }, sum),
    h('ul', { class: 'feel-list' }, parts.map(([n, f, p]) => h('li', {}, h('b', {}, n), h('span', { class: `lv lv${f ? f[2] : 'x'}` }, f ? f[0] : S.scen.person.cover !== 'none' ? 'Under the covers' : 'Against the bed'), f ? h('small', {}, app.speed(p.speed)) : null))),
    h('p', { class: 'hint' }, `Air around you: ${app.temp(y.air_temp_at_skin, 1)}. ${S.liveRoom ? `The whole room: ${app.temp(S.liveRoom.mean_temp, 1)} on average.` : ''} Live, from the last few seconds of air.`),
    more('roomnums', () => [h('table', { class: 'nums' },
      h('tr', {}, h('td', {}, 'Sweat level (0 dry, 1 soaked)'), h('td', {}, y.wettedness.toFixed(2))),
      h('tr', {}, h('td', {}, 'Heat your body makes'), h('td', {}, `${Math.round(y.metabolic_w)} W`)),
      h('tr', {}, h('td', {}, 'Heat leaving you now'), h('td', {}, `${Math.round(y.heat_removed_w)} W: air ${Math.round(y.convection_w)}, walls ${Math.round(y.radiation_w)}, breath ${Math.round(y.breathing_w)}, sweat ${Math.round(y.sweat_evaporated_w)}`)),
      h('tr', {}, h('td', {}, 'Most the room could take away'), h('td', {}, `${Math.round(y.cooling_capacity_w)} W`)),
      h('tr', {}, h('td', {}, 'Sweat drying'), h('td', {}, oz ? `${(y.sweat_l_per_hour * 33.814).toFixed(1)} fl oz an hour` : `${Math.round(y.sweat_l_per_hour * 1000)} ml an hour`)),
      h('tr', {}, h('td', {}, 'Air at your skin'), h('td', {}, `${app.speed(y.air_speed_at_skin)}, ${app.temp(y.air_temp_at_skin, 1)}`)),
      y.parts.map(p => h('tr', {}, h('td', {}, PART_NAMES[p.name] || p.name), h('td', {}, covered(p) ? 'covered' : `${app.speed(p.speed)}, ${app.temp(p.airTemp, 1)}, loses ${Math.round(p.conv + p.rad)} W`)))),
      h('p', { class: 'hint' }, 'Sweat level is how much of your skin has to stay wet to get rid of your heat (skin wettedness). Below 0.2 feels dry, above 0.5 you are soaked.')], 'The numbers'));
}

function savedList(app) {
  const S = app.S, sel = S.compareSel;
  if (!S.results.length) return h('div', { class: 'stack' }, h('h3', {}, 'Saved tests'), h('p', { class: 'hint' }, 'None yet. Save a test, change something (a fan, a window), save another, and compare them here.'));
  const cmp = button(`Compare ${sel.size > 1 ? sel.size : ''}`.trim(), () => compare(app), { pic: 'compare', disabled: sel.size < 2, small: true });
  return h('div', { class: 'stack' }, h('div', { class: 'head-line' }, h('h3', {}, 'Saved tests'), cmp), h('p', { class: 'hint' }, 'Tick two or more to compare them.'),
    h('ul', { class: 'saved-tests' }, S.results.map(r => {
      const [word, color] = LEVELS[r.level ?? 1] || LEVELS[1]; let armed = false;
      const del = button('', () => { if (!armed) { armed = true; del.classList.add('danger'); fill(del, h('span', {}, 'Delete?')); setTimeout(() => { if (del.isConnected) { armed = false; del.classList.remove('danger'); fill(del, icon('trash', 16)); } }, 3000); return; } app.api('/api/results/delete', { body: { id: r.id } }).then(() => { sel.delete(r.id); app.refreshSaved(); }).catch(app.report); }, { pic: 'trash', title: 'Delete this test (it cannot be brought back)', small: true });
      return h('li', {}, h('input', { type: 'checkbox', checked: sel.has(r.id), 'aria-label': `Compare ${r.label}`, onchange: (e) => { e.target.checked ? sel.add(r.id) : sel.delete(r.id); renderLeft(app); } }),
        h('button', { type: 'button', class: 'link', onclick: () => showResult(app, r.id) }, h('b', {}, r.label), h('small', { style: `color:${color}` }, word)), del);
    })));
}

async function showResult(app, id) {
  const r = await app.api('/api/result?id=' + encodeURIComponent(id)).catch(() => null); if (!r) { toast("That test couldn't be opened."); return; }
  const y = r.you || {}, [word, color] = levelOf(y);
  const close = dialog(r.label, h('div', { class: 'verdict', style: `--c:${color}` }, h('b', {}, word), h('span', {}, (y.verdict || '').split(': ').slice(1).join(': '))),
    h('table', { class: 'nums' },
      h('tr', {}, h('td', {}, 'Air at your skin'), h('td', {}, `${app.speed(y.air_speed_at_skin || 0)} (${feel(y.air_speed_at_skin || 0)[0].toLowerCase()}), ${app.temp(y.air_temp_at_skin ?? 0, 1)}`)),
      h('tr', {}, h('td', {}, 'Sweat level'), h('td', {}, (y.wettedness ?? 0).toFixed(2))),
      h('tr', {}, h('td', {}, 'Heat leaving you'), h('td', {}, `${Math.round(y.heat_removed_w || 0)} of ${Math.round(y.metabolic_w || 0)} W your body makes`)),
      h('tr', {}, h('td', {}, 'The whole room'), h('td', {}, `${app.temp(r.room?.mean_temp ?? 0, 1)} on average`)),
      h('tr', {}, h('td', {}, 'Test'), h('td', {}, `${Math.round(r.sim_seconds)} s of air, the last ${Math.round(r.averaged_seconds)} s averaged, ${app.len(r.cell_size)} detail`))),
    h('div', { class: 'btns' }, button('Open this room', () => { close(); app.setRoom(r.scenario, `Opened the room of "${r.label}".`); app.step('room'); }, { look: 'go' })));
}

async function compare(app) {
  const S = app.S, ids = [...S.compareSel];
  const rs = (await Promise.all(ids.map(id => app.api('/api/result?id=' + encodeURIComponent(id)).catch(() => null)))).filter(Boolean);
  rs.sort((a, b) => (a.you?.wettedness ?? 9) - (b.you?.wettedness ?? 9));
  if (rs.length < 2) { toast('Tick two or more saved tests to compare them.'); return; }
  const best = rs[0], second = rs[1], same = Math.abs((best.you?.wettedness ?? 0) - (second.you?.wettedness ?? 0)) < 0.03;
  dialog('Driest first', { wide: true }, h('p', { class: 'say' }, same ? `"${best.label}" and "${second.label}" feel about the same.` : `"${best.label}" keeps you driest.`),
    h('table', { class: 'nums cmp' }, h('tr', {}, h('th', {}, 'Test'), h('th', {}, 'Feels'), h('th', {}, 'Breeze'), h('th', {}, 'Sweat level'), h('th', {}, 'Air at your skin')),
      rs.map((r, i) => { const y = r.you || {}; return h('tr', { class: i === 0 ? 'best' : '' }, h('td', {}, r.label), h('td', {}, levelOf(y)[0]), h('td', {}, feel(y.air_speed_at_skin || 0)[0]), h('td', {}, (y.wettedness ?? 0).toFixed(2)), h('td', {}, `${app.speed(y.air_speed_at_skin || 0)}, ${app.temp(y.air_temp_at_skin ?? 0, 1)}`)); })),
    h('p', { class: 'hint' }, 'A fair comparison needs the same length of test for each. Sweat level: below 0.2 dry, above 0.5 soaked.'));
}
void TYPES; void toggle;
