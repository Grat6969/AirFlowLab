// A clip in plain words: what it shows, what it compares, what the number means, which thing
// it is about. Also changes the words of a clip when its star is swapped for something else.

import { THINGS, plainName } from './things.js';
import { SPOT, sideOf } from './scene.js';
import { lenText, tempText, speedText, timeText } from '../units.js';
import { nameOf } from './library.js';

export const labelOf = (t) => (t ? t.label || THINGS[t.what]?.label || nameOf(t.what) || String(t.what).replace(/^model:/, '') : '');
export const inSentence = (t) => (t?.label ? t.label : plainName(labelOf(t))); // "window AC", "Christmas tree"
export const allThings = (s) => [...s.things, ...s.sides.flatMap(q => q.add)];
export const versionName = (s, k) => s.sides[k]?.label || (s.sides.length > 1 ? `Version ${'ABCD'[k]}` : 'the clip');
// id -> a name nobody can mix up: "Chair", "Chair 2"
export function namesOf(s) { const seen = new Map(), out = new Map(); for (const t of allThings(s)) { const l = labelOf(t), n = (seen.get(l) || 0) + 1; seen.set(l, n); out.set(t.id, n > 1 ? `${l} ${n}` : l); } return out; }

// ---------- which thing is the clip about? ----------
const PLAIN = new Set(['couch', 'bed', 'desk', 'table', 'chair', 'officechair', 'bookshelf', 'tv', 'person', 'monitor']), AIRY = new Set(['windowac', 'minisplit', 'boxfan', 'pedfan', 'deskfan', 'ceilfan', 'heater', 'radiator']);
export function starOf(s) {
  const all = allThings(s); if (!all.length) return null; const changes = (t, f) => s.sides.some(q => { const c = q.change[t.id]; return c && f(c); }) || s.sides.some(q => q.add.includes(t));
  const pickFrom = (l) => l.find(t => !PLAIN.has(t.what) && !AIRY.has(t.what)) || l.find(t => !PLAIN.has(t.what)) || l[0];
  const hid = all.filter(t => changes(t, c => c.hide !== undefined)), moved = all.filter(t => changes(t, () => true)); return pickFrom(hid.length ? hid : moved.length ? moved : all) || null;
}

// ---------- facts ----------
const COLORED = { heat: 'colored by how warm it is', speed: 'colored by how fast it moves', smoke: 'with the smoke, steam or smell drifting in it', pressure: 'and where it pushes and pulls on the surface' };
export function showsText(s) { const where = { whole: s.place.type === 'room' ? 'The air of the whole room' : 'The air all around', sheet: 'One slice of the air, in 3D', flat: 'One slice of the air, seen flat' }[s.show.look]; return `${where}, ${COLORED[s.show.what]}.`; }
export function compareText(s) { return s.sides.length < 2 ? 'One picture. Nothing is compared.' : s.sides.map((_, k) => versionName(s, k)).join(' or '); }
export function placeText(s, long = false) { const p = s.place, u = s.units, air = tempText(p.air, u); if (p.type === 'room') return `${long ? 'A room, ' : ''}${lenText(p.size[0], u)} by ${lenText(p.size[2], u)}, ${air}`; const wind = p.wind ? `${speedText(p.wind, u)} wind` : 'no wind'; return { outdoors: `Outside, ${air}, ${wind}`, road: `On the road, ${wind}`, tunnel: `Wind tunnel, ${wind}` }[p.type]; }
export function spotText(s) { // where the number is read
  const at = s.measure.at; if (Array.isArray(at)) return 'at a spot you placed'; const t = at && allThings(s).find(q => q.id === at); if (!t) return s.place.type === 'room' ? 'in the middle of the room' : 'in the middle'; return t.what === 'person' ? (t.label ? `at the face of ${t.label}` : "at the person's face") : `just above the ${inSentence(t)}`;
}
export const MEASURES = { // [short name, what it answers, icon]
  temp: ['Temperature at one spot', 'How warm is the air right here?', 'heat'], roomtemp: ['Temperature of the whole room', 'How warm does the room get?', 'place'], speed: ['Breeze at one spot', 'How hard does the air blow right here?', 'air'], smoke: ['Smoke or smell at one spot', 'How much of it gets here?', 'smoke'], escaped: ['Smoke that gets out', 'How much escapes?', 'smoke'],
  drag: ['Push of the wind', 'How hard does the wind push on it?', 'run'], dragrel: ['Push, compared in percent', 'Same, with the first version as 100%', 'gauge'], dragcoef: ['How slippery the shape is', 'Low is slippery, high is a brick', 'gauge'], lift: ['Lift', 'Does the wind pick it up?', 'upload'], none: ['No number', 'Only show the air', 'eye'],
};
export function numberText(s) {
  const m = s.measure, spot = SPOT.includes(m.what) ? spotText(s) : '', t = m.at && !Array.isArray(m.at) && allThings(s).find(q => q.id === m.at), it = t ? `the ${inSentence(t)}` : 'it';
  return { temp: `How warm the air is ${spot}.`, roomtemp: 'How warm the whole room is on average.', speed: `How fast the air moves ${spot}.`, smoke: `How much smoke or smell is in the air ${spot}.`, escaped: 'How much of the smoke gets out.', drag: `How hard the wind pushes on ${it}.`, dragrel: `How hard the wind pushes on ${it}, compared with the first version.`, dragcoef: 'How slippery the shape is. Low is slippery.', lift: `How much the wind lifts ${it}.`, none: 'No number, just the air.' }[m.what];
}
export function winnerText(s) { if (s.sides.length < 2 || s.measure.what === 'none' || s.measure.best === 'none') return ''; const low = s.measure.best === 'low'; return `The ${{ temp: ['coolest', 'warmest'], roomtemp: ['coolest', 'warmest'], speed: ['calmest', 'breeziest'], smoke: ['cleanest', 'smokiest'], escaped: ['one that lets out the least', 'one that lets out the most'] }[s.measure.what]?.[low ? 0 : 1] || (low ? 'lowest number' : 'highest number')} wins.`; }
export function paceText(s) { const k = s.time.run / s.time.clip; return k >= 1.15 ? `${k >= 9.5 ? Math.round(k) : +k.toFixed(1)} times faster than life` : k <= 0.87 ? `slow motion, ${1 / k >= 9.5 ? Math.round(1 / k) : +(1 / k).toFixed(1)} times slower than life` : 'as fast as in real life'; }
export const timeLine = (s) => `${timeText(s.time.clip)} of video for ${timeText(s.time.run)} of air`;
export const videoLength = (s) => s.time.clip + s.time.hold + (s.intro?.for || 0) + (s.ending?.for || 0);

// ---------- what differs between versions ----------
const word = (v) => (v === true ? 'on' : v === false ? 'off' : String(v));
export function optionText(T, k, v, u) { const o = T?.opts?.[k]; if (!o) return `${k}: ${word(v)}`; if (o.kind === 'color') return 'other color'; if (o.kind === 'num') { const n = o.unit === '°C' ? tempText(v, u) : o.unit === 'm' ? lenText(v, u) : o.unit === 'm/s' ? speedText(v, u) : `${(+v).toLocaleString('en-US')}${o.unit ? ' ' + o.unit : ''}`; return `${o.label.toLowerCase()} ${n}`; } return `${o.label.toLowerCase()} ${word(v)}`; }
export function changeText(s, id, c) {
  const u = s.units; if (id === 'place') return Object.entries(c).map(([k, v]) => ({ air: `air ${tempText(v, u)}`, outside: `${typeof v === 'number' ? tempText(v, u) : v} outside`, wind: `wind ${typeof v === 'number' ? speedText(v, u) : v}`, openings: 'other windows and doors', size: 'other room size', floor: 'other floor', walls: 'other walls' }[k] || 'another room')).filter((v, i, a) => a.indexOf(v) === i).join(', ');
  const t = s.things.find(q => q.id === id), n = inSentence(t) || id; if (c.hide === true) return `no ${n}`; const bits = []; if (c.at) bits.push('in another place'); if (c.turn !== undefined) bits.push('turned'); if (c.tip !== undefined || c.roll !== undefined) bits.push('tipped'); if (c.size !== undefined) bits.push('another size'); if (c.y !== undefined && !c.at) bits.push('at another height'); if (c.on !== undefined) bits.push('on something else'); if (c.opts) bits.push(...Object.entries(c.opts).map(([k, v]) => optionText(THINGS[t?.what], k, v, u))); if (c.heat !== undefined) bits.push('another heat'); if (c.color !== undefined || c.finish !== undefined) bits.push('another color'); if (c.smoke !== undefined) bits.push(c.smoke ? 'smoking' : 'no smoke'); if (c.hide === false && !bits.length) return `with ${n}`; return `${n} ${bits.join(', ') || 'changed'}`;
}
// Versions that come out the same compare nothing
export function sameVersions(s) { if (s.sides.length < 2) return false; const key = (k) => { const q = sideOf(s, k); return JSON.stringify([q.place, q.things]); }, a = key(0); return s.sides.every((_, k) => key(k) === a); }

// ---------- words after a swap ----------
export const plural = (w) => (/^(person)$/i.test(w) ? w.replace(/person/i, (m) => (m[0] === 'P' ? 'People' : 'people')) : /man$/i.test(w) ? w.replace(/man$/i, 'men') : /(fish|sheep|deer|moose|aircraft)$/i.test(w) ? w : /[^aeiou]y$/i.test(w) ? w.slice(0, -1) + 'ies' : /(s|x|z|ch|sh)$/i.test(w) ? w + 'es' : w + 's');
const DULL = new Set(['giant', 'small', 'plain', 'hot', 'air', 'real', 'old', 'big', 'the', 'and', 'of', 'a', 'rubber', 'boiling', 'window', 'space', 'school', 'traffic', 'greek', 'stone', 'flying', 'gaming', 'desk', 'box', 'ceiling', 'pedestal', 'office', 'birthday', 'shopping', 'coffee', 'cooling', 'christmas', 'wind', 'room']);
const vowel = (w) => /^[aeiou]/i.test(w) && !/^(u(fo|n[ai]|s[ae])|eu|one)/i.test(w);
export function swapWords(text, t, next) { // "There's a cow in the living room", cow, "elephant" -> "There's an elephant in the living room"
  if (!text) return text; const full = labelOf(t), bare = full.replace(/[^\w ]/g, ' ').trim(), list = [full, bare, ...(THINGS[t.what] ? [t.what] : []), t.id?.replace(/\d+$/, ''), ...bare.split(/\s+/).filter(w => w.length > 2 && !DULL.has(w.toLowerCase())).reverse()].filter(w => w && w.length > 2 && /^[A-Za-z]/.test(w) && !/^(thing|you)$/i.test(w)); let out = text;
  for (const w of [...new Set(list.map(q => q.toLowerCase()))].sort((a, b) => b.length - a.length)) { const esc = (q) => q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); let hit = false; for (const [from, to] of [[plural(w), plural(next)], [w, next]]) out = out.replace(new RegExp(`(\\b[Aa]n?\\s+)?(?<![\\w{])${esc(from)}(?![\\w}])`, 'gi'), (m, art, i, all) => { hit = true; const first = !art && (i === 0 || /[.?!:]\s*$/.test(all.slice(0, i))); return (art ? (art[0] === 'A' ? 'A' : 'a') + (vowel(to) ? 'n ' : ' ') : '') + (first ? to[0].toUpperCase() + to.slice(1) : to); }); if (hit) break; }
  return out;
}
