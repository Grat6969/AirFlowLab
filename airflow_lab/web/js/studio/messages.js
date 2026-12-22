// What the app has to say about the open clip, in plain words and with a button that fixes it.
// The simulation has its own, technical notes (scene.js); this turns them into something a
// person can act on, and looks for mistakes the simulation doesn't mind but a viewer would.

import { THINGS } from './things.js';
import { SPOT, sideOf } from './scene.js';
import { lenText, tempText, timeText } from '../units.js';
import { allThings, inSentence, labelOf, sameVersions, starOf, versionName } from './explain.js';
import { outside, resizeRoom, pullIn, boxes, freeSpot, windTime, yardFor } from './placing.js';
import { isLibrary, nameOf } from './library.js';

const list = (a, and = 'and') => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} ${and} ${a[a.length - 1]}`);
const byId = (s, id) => allThings(s).find(t => t.id === id);
const airy = (t) => (THINGS[t.what]?.air?.(t.opts || {}, THINGS[t.what]) || []);
const smokes = (t) => t.smoke > 0 || airy(t).some(e => e.smoke);
// does anything in the clip set the air in motion?
const alive = (s) => s.sides.some((_, k) => { const q = sideOf(s, k), p = q.place; return (p.type !== 'room' && p.wind > 0) || (p.type === 'room' && p.openings.length && Math.abs(p.outside - p.air) > 0.5) || (p.walls !== 'insulated' && Math.abs(p.walls - p.air) > 0.5) || q.things.some(t => airy(t).length || (t.heat && (t.heat.watts || Math.abs((t.heat.temp ?? p.air) - p.air) > 0.5)) || THINGS[t.what]?.start); });

// fixes: [[label, (app) => ...]]. info: good to know, not a problem. The most important first.
export function advice({ scene: s, models, D, sides, cells }) {
  const out = [], say = (text, fixes = [], info = false) => { if (!out.some(q => q.text === text)) out.push({ text, fixes, info }); }, room = s.place.type === 'room', all = allThings(s), u = s.units, raw = D?.sides.flatMap((q, k) => q.b.warnings.map(w => ({ w, k }))) || [], where = (k) => (s.sides.length > 1 ? ` in "${versionName(s, k)}"` : ''), size = (v) => `${lenText(v[0], u)} by ${lenText(v[2], u)}`;

  // a library thing or an own 3D file that isn't there (yet): kept in the clip, shown again as soon as it can be
  if (s.lost?.length) { const n = s.lost.length, t = s.lost[0].t, name = t.label || (isLibrary(t.what) ? nameOf(t.what) : String(t.what).slice(6)); say(n > 1 ? `${n} things in this clip can't be opened right now, so they are left out. Nothing is lost.` : `${name ? `"${name}"` : 'One thing in this clip'} can't be opened right now, so it is left out. Nothing is lost.`, [['Try again', (app) => app.tryLost()], ['Take it out for good', (app) => app.edit((z) => { delete z.lost; })]]); }
  if (!all.length) say(room ? 'This room is empty. Put something in it that blows, heats or cools.' : 'Nothing here yet. Put something in the wind.', [['Add something', (app) => { app.S.swap = null; app.addSomething(); }]], true);
  for (const q of room ? outside(s, models) : []) {
    const t = byId(s, q.id), n = inSentence(t), L = Math.max(q.size[0], q.size[2]), tall = q.size[1] > s.place.size[1] + 0.02; if (q.big) say(tall && L <= Math.max(s.place.size[0], s.place.size[2]) ? `The ${n} is ${lenText(q.size[1], u)} tall and the ceiling is at ${lenText(s.place.size[1], u)}.` : `The ${n} is ${lenText(L, u)} long. This room is only ${size(s.place.size)}.`, [['Make the room bigger', (app) => app.edit((z) => { [0, 2, 1].forEach(a => { const need = q.size[a] + (a === 1 ? 0.4 : 1.6); if (z.place.size[a] < need) resizeRoom(z, a, +need.toFixed(2), models); }); settle(z, q.id, models); })], ['Shrink it to fit', (app) => { const k = Math.min(...[0, 1, 2].map(a => (a === 1 ? 0.92 : 0.85) * s.place.size[a] / q.size[a])); app.edit((z) => { const r = byId(z, q.id); r.size = +(r.size * k).toFixed(3); settle(z, q.id, models); }); }]]);
    else say(`The ${n} sticks out of the room.`, [['Pull it in', (app) => app.edit((z) => settle(z, q.id, models))]]);
  }
  { const yard = yardFor(s, models); if (yard) say('Part of what stands here is outside the piece of air that is worked out.', [['Make the place bigger', (app) => app.edit((z) => { z.place.size = yard; })]]); }
  { const t = windTime(s, models); if (t) say(s.time.run > t ? `The wind is past something this small in no time, so ${timeText(s.time.run)} of it is only a blur.` : `${timeText(s.time.run)} is too short for the wind to get past something this big.`, [[s.time.run > t ? 'Slow it down' : 'Give it more time', (app) => app.edit((z) => { z.time.run = t; })]], true); }
  if (sameVersions(s)) say(`${s.sides.length === 2 ? 'Both' : `All ${s.sides.length}`} versions are the same, so there is nothing to compare.`, [['Show just one', (app) => app.edit((z) => { z.sides = [{ ...z.sides[0], label: '' }]; })], ['Make one different', (app) => { app.S.side = s.sides.length - 1; app.step('change', 'compare'); }]]);
  else if (all.length && !alive(s)) say(room ? 'Nothing in here moves the air yet. A fan, an AC, a heater or an open window would.' : 'There is no wind and nothing warm, so the air stands still.', [room ? ['Add a fan', (app) => { app.S.swap = null; app.addThing('pedfan'); }] : ['Make some wind', (app) => app.edit((z) => { z.place.wind = 6.7; })], ['Add something', (app) => { app.S.swap = null; app.addSomething(); }]]);

  // the number, and what is shown
  const m = s.measure; if (['smoke', 'escaped'].includes(m.what) || s.show.what === 'smoke') if (all.length && !all.some(smokes)) { const st = starOf(s); say('Nothing here gives off smoke, steam or smell, so there is none to see.', [[`Make the ${inSentence(st)} smoke`, (app) => app.edit((z) => { byId(z, st.id).smoke = 1; })], ['Show warm and cold instead', (app) => app.edit((z) => { z.show.what = 'heat'; z.show.scale = undefined; z.show.range = null; if (['smoke', 'escaped'].includes(z.measure.what)) Object.assign(z.measure, { what: room ? 'roomtemp' : 'none', say: '' }); })]]); }
  if (['drag', 'dragrel', 'dragcoef', 'lift'].includes(m.what) && !(s.place.wind > 0 && !room)) say('The push of the wind can only be measured where there is wind.', room ? [['Measure a breeze instead', (app) => app.edit((z) => { Object.assign(z.measure, { what: 'speed', say: '', best: 'none', at: null }); })]] : [['Make some wind', (app) => app.edit((z) => { z.place.wind = 13.4; })]]);
  if (m.what !== 'none' && m.at && !Array.isArray(m.at) && !byId(s, m.at)) say('What you measured at is gone.', [['Pick another spot', (app) => app.addThing('@' + (SPOT.includes(m.what) ? m.what : 'temp'))], ['No number', (app) => app.edit((z) => { z.measure.what = 'none'; })]]);
  for (const { w, k } of raw) {
    if (/inside something solid/.test(w)) { const b = D.sides[k].b, at = b.mark.map((v, a) => v - b.off[a]), hit = [...boxes(s, models)[k].values()].filter(q => at.every((v, a) => v > q.lo[a] - 0.05 && v < q.hi[a] + 0.05)).sort((p, q) => (q.hi[1] - q.lo[1]) - (p.hi[1] - p.lo[1]))[0]; say(`The measuring point is inside ${hit ? `the ${inSentence(hit.t)}` : 'something solid'}${where(k)}. There is no air in there.`, [['Move it out', (app) => app.edit((z) => { const top = hit ? hit.hi[1] + 0.2 : at[1] + 0.5, H = room ? z.place.size[1] - 0.15 : 1e6; z.measure.at = top < H ? [at[0], +top.toFixed(3), at[2]].map(v => +v.toFixed(3)) : [+(hit.hi[0] + 0.25).toFixed(3), +at[1].toFixed(3), +at[2].toFixed(3)]; })]]); }
    const who = all.find(t => w.startsWith(labelOf(t)) || w.startsWith(t.label || '\0'));
    if (/isn't running/.test(w) && D.live && who) say(`The ${inSentence(who)} can't breathe${where(k)}: something covers the side where it takes in air, so it is off.`, [['Give it more room', (app) => app.edit((z) => { const t = byId(z, who.id), rest = { ...z, things: z.things.filter(q => q.id !== who.id) }, f = freeSpot(rest, who.what, models, who.opts, who.size); Object.assign(t, f); for (const q of z.sides) if (q.change[who.id]) for (const c of ['at', 'y', 'turn']) delete q.change[who.id][c]; })], ['Show me', (app) => app.selectPart(who.id)]]);
    if (/doesn't touch any air/.test(w) && who && D.sides[k].b.dx <= 0.12) say(`The ${inSentence(who)} is completely covered${where(k)}, so its heat can't get into the air.`, [['Show me', (app) => app.selectPart(who.id)]]);
  }
  if (room && s.place.openings.length && Math.abs(s.place.outside - s.place.air) < 0.6 && !all.some(t => airy(t).some(e => e.push))) say(`It is ${tempText(s.place.outside, u)} inside and outside, so hardly any air will go through the ${s.place.openings[0].kind}.`, [['Make it cold outside', (app) => app.edit((z) => { z.place.outside = +(z.place.air - 11.1).toFixed(1); })], ['Set it myself', (app) => app.step('change', 'place')]], true);

  // so small that not one cell of air is in its way
  if (sides?.length && (room || s.place.size)) { const dx = Math.max(...sides.map(q => Math.cbrt(q.dims[0] * q.dims[1] * q.dims[2] / cells))), seen = new Set(); for (const m of boxes(s, models)) for (const [id, q] of m) { const long = Math.max(...q.hi.map((v, a) => v - q.lo[a])); if (seen.has(id) || long > 1.6 * dx || q.t.heat || smokes(q.t) || airy(q.t).length) continue; seen.add(id); say(`The ${inSentence(q.t)} is only ${lenText(long, u)} long. ${room ? 'A whole room of air' : 'This much air'} doesn't notice that.`, [['Make it giant', (app) => app.edit((z) => { const r = byId(z, id); r.size = +Math.min(100, r.size * 1.3 / long).toFixed(2); })]], true); } }

  // how fine the air is: the app picks that by itself, so this only shows when someone chose a low setting or the place is huge
  if (sides && D?.sides.length === sides.length) sides.forEach((q, k) => { const b = D.sides[k].b, dx = Math.cbrt(b.dims[0] * b.dims[1] * b.dims[2] / cells), own = s.detail === 'auto' ? [] : [['Let the app choose', (app) => app.edit((z) => { z.detail = 'auto'; })]]; if (q.front && Math.sqrt(q.front) < 12 * dx) say(own.length ? `This is small for such a big place${where(k)}, so the number will be rough.` : `Something this thin is hard to measure${where(k)}, so take the number as a rough one.`, own, !own.length); if (q.gaps.some(g => g < 3.9 * dx)) say(`The opening is small for a place this big${where(k)}, so the air through it will be rough.`, own); });
  return out;
}
// Put a thing back inside the room, and everyone sitting on it along with it.
function settle(z, id, models) {
  const t = byId(z, id); if (!t) return; const go = (q, box) => { const at = pullIn(box, q.at, z.place.size), d = [at[0] - q.at[0], at[1] - q.at[1]]; if (!d[0] && !d[1]) return; q.at = at; for (const r of allThings(z)) if (r.on === id) r.at = [+(r.at[0] + d[0]).toFixed(3), +(r.at[1] + d[1]).toFixed(3)]; };
  const all = boxes(z, models), base = all.find(m => m.get(id))?.get(id); if (base) go(t, base); z.sides.forEach((q, k) => { const c = q.change[id]; if (c?.at) { const b = boxes(z, models)[k].get(id); if (b) c.at = pullIn(b, c.at, z.place.size); } }); if (t.y !== null && base) t.y = +Math.max(0, Math.min(t.y, z.place.size[1] - (base.hi[1] - base.lo[1]) - 0.02)).toFixed(3);
}

// ---------- when something fails ----------
const KNOWN = [
  [/No video format works|cannot make videos/i, 'This PC could not make a video file. Update Microsoft Edge and the driver of your graphics card, then try again.'],
  [/out of memory|allocation|buffer size|too large|exceeds/i, 'That was too much for the graphics card. Close games and other heavy programs, or pick a lower detail (3 Make the video > More options).'],
  [/disk is nearly full/i, 'Your disk is nearly full, so the video could not be saved. Free up some space and try again.'],
  [/Too many different things/i, 'There are more things in this clip than the app can handle at once. Remove a few.'],
  [/lost|destroyed/i, 'The graphics card stopped for a moment. Try again.'], [/Failed to fetch|NetworkError|Load failed/i, 'The app lost contact with its own helper program. Close this window and open AirflowLab again. Your clips are saved.'],
  [/that clip is gone/i, 'That clip was deleted.'], [/that (video|file) is gone/i, 'That video file was moved or deleted.'],
];
// { text, detail }: what to tell, and the technical words for whoever wants them
export function plainError(e, doing = '') { const m = e?.message || String(e), hit = KNOWN.find(([r]) => r.test(m)); return { text: hit ? hit[1] : `Something went wrong${doing ? ` while ${doing}` : ''}. Nothing is lost; try again.`, detail: m }; }
export { list };
