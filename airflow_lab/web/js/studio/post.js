// The words that go with a video: caption, hashtags, a pinned comment with the
// setup, and the text that lets Claude write new clips.

import { THINGS, plainName } from './things.js';
import { FLOORS, SHOW, MEASURE, DETAIL } from './scene.js';
import { showValue, toUnit, THEMES } from './frame.js';
import { FONTS, PALETTES, SHAPES, WALLS, MOVES, TITLES, NAME_AT, STICKERS, CARD_LOOKS, FINISHES, HATS, HAIR, SOUNDS } from './looks.js';
import { nameOf, libraryIds, creditText } from './library.js';

const T = (v, u) => Math.round(toUnit.temp(v, u)) + (u === 'us' ? '°F' : '°C');
const V = (v, u) => showValue('speed', v, u);
const M = (v, u) => (u === 'us' ? (v * 3.28084 >= 10 ? Math.round(v * 3.28084) : +(v * 3.28084).toFixed(1)) + ' ft' : (v >= 10 ? Math.round(v) : +v.toFixed(1)) + ' m');
const label = (t) => (t.label || nameOf(t.what) || (t.what.startsWith('model:') ? t.what.slice(6) : THINGS[t.what]?.label) || t.what);

export function hashtagsFor(s, mine = '') {
  const tags = []; if (s.place.type === 'tunnel' || s.place.type === 'road') tags.push('#aerodynamics', '#windtunnel'); else if (s.show.what === 'smoke') tags.push('#smoke'); else if (s.things.some(t => ['windowac', 'minisplit', 'heater', 'boxfan', 'pedfan', 'ceilfan', 'radiator'].includes(t.what))) tags.push('#hvac');
  tags.push('#physics', '#simulation', '#engineering', '#cfd'); const own = mine.split(/[\s,]+/).filter(Boolean).map(t => (t[0] === '#' ? t : '#' + t)); return [...new Set([...own, ...tags])].slice(0, 6).join(' ');
}
export function captionFor(s, result, tags) { const q = [s.title, s.question].filter(Boolean).map(t => (/[.?!]$/.test(t) ? t : t + '.')).join(' '), credit = creditText(libraryIds(s), true); return `${q}${credit ? '\n\n' + credit : ''}\n\n${tags}`.trim() + (result ? '' : ''); }

// The pinned comment: what was simulated, what came out, what was left out.
export function setupNotes(s, info = {}) {
  const u = s.units, p = s.place, o = []; const room = { room: 'Room', outdoors: 'Outdoors', road: 'Moving road', tunnel: 'Wind tunnel' }[p.type];
  o.push(`${room}${p.type === 'room' ? ` ${M(p.size[0], u)} x ${M(p.size[2], u)} x ${M(p.size[1], u)} high` : ''}, air ${T(p.air, u)}${p.openings.length ? `, outside ${T(p.outside, u)}` : ''}${p.wind && p.type !== 'room' ? `, ${V(p.wind, u)} wind` : ''}.`);
  const power = []; for (const t of [...s.things, ...s.sides.flatMap(q => q.add)]) { const D = THINGS[t.what], n = plainName(label(t)); for (const e of D?.air ? D.air(t.opts, D) : []) { if (e.watts) power.push(e.dry ? `${n} rated ${t.opts.btu.toLocaleString('en-US')} BTU/h, of which ${Math.round(-e.watts).toLocaleString('en-US')} W cools the air and the rest dries it` : `${n} ${e.watts < 0 ? `removes ${Math.round(-e.watts).toLocaleString('en-US')} W` : `${Math.round(e.watts).toLocaleString('en-US')} W into the air`}`); if (e.speed && e.push && !/ac|split/.test(t.what)) power.push(`${n} blows ${V(e.speed, u)}`); if (e.hold !== undefined) power.push(`${n} air held at ${T(e.hold, u)}`); } if (t.heat?.watts) power.push(`${n} ${Math.round(t.heat.watts * (1 - t.heat.radiant)).toLocaleString('en-US')} W into the air`); if (t.heat?.temp !== undefined) power.push(`${n} surface ${T(t.heat.temp, u)}`); } const uniq = p.type === 'road' || p.type === 'tunnel' ? [] : [...new Set(power)].slice(0, 7); if (uniq.length) { const t = uniq.join(', '); o.push(t[0].toUpperCase() + t.slice(1) + '.'); }
  const got = (info.values || []).map((v, i) => (v && v !== '–' ? `${s.sides[i]?.label ? s.sides[i].label + ' ' : ''}${v}` : '')).filter(Boolean); if (got.length) o.push('Result: ' + got.join(', ') + '.');
  const cells = info.cells ? `${info.cells >= 1e6 ? (info.cells / 1e6).toFixed(1) + ' million' : Math.round(info.cells / 1000) + ',000'} air cells${info.dx ? ` of ${u === 'us' ? +(info.dx * 39.37).toFixed(1) + ' in' : +(info.dx * 100).toFixed(1) + ' cm'}` : ''}` : ''; o.push(`3D large-eddy simulation (lattice Boltzmann) on my own PC${cells ? `, ${cells}` : ''}.`);
  const not = []; if (p.type === 'room' && s.show.what === 'heat') not.push('heat radiating straight from surface to surface', 'heat leaking through walls'); if (p.type === 'outdoors' && s.show.what === 'heat') not.push('sunshine'); if (s.show.what === 'smoke') not.push('particles settling or drying out'); if ((p.type === 'road' || p.type === 'tunnel') && [...s.things, ...s.sides.flatMap(q => q.add)].some(t => ['semi', 'pickup', 'car', 'bus'].includes(t.what))) not.push('spinning wheels', 'engine airflow'); if (not.length) o.push(`Not included: ${not.join(', ')}.`); const credit = creditText(libraryIds(s)); if (credit) o.push(credit); return o.join('\n');
}

// ---------- for Claude ----------
export function catalogText() { // every thing and setting in a few thousand characters
  const groups = new Map(); for (const [k, D] of Object.entries(THINGS)) { const o = Object.entries(D.opts || {}).filter(([q, v]) => q[0] !== '_' && v.kind !== 'color').map(([q, v]) => (v.kind === 'pick' ? `${q}:${v.options.join('|')}` : v.kind === 'num' ? `${q}:${v.min}-${v.max}${v.unit ? ' ' + v.unit : ''} (${v.def})` : `${q}:true|false (${v.def})`)); (groups.get(D.group) || groups.set(D.group, []).get(D.group)).push(`${k}${o.length ? ` {${o.join(', ')}}` : ''}`); } return [...groups].map(([g, l]) => `${g}: ${l.join('; ')}`).join('\n');
}
export const GUIDE = `A clip is one JSON object. Units: metres, °C, m/s, watts (the video can show °F/mph: units "us"). Coordinates: x left to right, y up, z from the back wall (0) toward the viewer. turn: 0 faces the viewer, 90 right, 180 away, 270 left. Wind blows left to right. Outdoors, road and tunnel: (0, 0) is the middle.

{ "title": "short hook", "question": "second line",
  "place": { "type": "room" | "outdoors" | "road" (moving road) | "tunnel" (no floor), "size": [width, height, depth] (needed for rooms), "air": °C at the start, "outside": °C, "walls": "insulated" or °C, "floor": "${Object.keys(FLOORS).join('|')}", "wind": m/s, "openings": [{ "wall": "left|right|back|front|ceiling", "at": metres along the wall, "y": bottom edge, "w": , "h": , "kind": "window|door|hole" }] },
  "things": [{ "id": "name", "what": "<thing>", "at": [x, z], "y": height of its bottom (leave out = on the floor), "on": "id of thing to sit on", "turn": deg, "tip": deg, "size": scale (1 = real size), "opts": {…}, "heat": { "temp": °C } or { "watts": W, "radiant": 0-1 } or null, "hide": true|false }],
  "sides": [{ "label": "No cow", "change": { "cow": { "hide": true }, "place": { "air": 30 } } }, { "label": "Cow" }] (1 to 4, compared side by side; change only the one thing being tested),
  "show": { "what": "${Object.keys(SHOW).join('|')}", "look": "whole" (the air of the whole room as haze and particles; the default) | "sheet" (one sheet cut through it, in 3D) | "flat" (that sheet seen flat), "particles": 0-50000 (optional), "opacity": 0-1 (how solid the particles are; 0.6 is normal), "range": [lo, hi] (optional), "slice": { "axis": "x|y|z", "at": metres } (for sheet and flat), "camera": { "az": deg, "el": deg, "zoom": 1, "orbit": deg } },
  "measure": { "what": "${Object.keys(MEASURE).join('|')}", "at": "thing id" or [x, y, z], "radius": m, "say": "words under the number", "best": "low|high|none" },
  "time": { "run": simulated seconds, "clip": video seconds (8-15) }, "units": "us|metric", "detail": "${Object.keys(DETAIL).join('|')}" (leave out: auto picks what the clip needs), "beats": [{ "at": sec, "text": "caption", "for": sec }], "comment": { "user": "@name", "text": "viewer comment being answered" }, "note": "small print" }

Looks (all optional; leave them out for the plain look; they never change the air or the numbers):
- any thing, and "change" in a side: "color": "#rrggbb", "finish": "${Object.keys(FINISHES).join('|')}". A person's "opts" also take "shirt": 0-5 (a ready color set), "top", "pants", "skin", "hairColor", "hatColor" (#rrggbb), "hair": "${Object.keys(HAIR).join('|')}", "hat": "${Object.keys(HATS).join('|')}".
- "place": "floorColor": "#rrggbb", "wallColor": "#rrggbb", "wallStyle": "${Object.keys(WALLS).slice(1).join('|')}".
- "show": "scale": "${Object.keys(PALETTES).join('|')}" or your own "#a,#b,#c" (2 to 8 colors, cold to hot), "size": 0.3-4 (particle size, 1 normal), "trail": 0.1-3 (trail length), "shape": "${Object.keys(SHAPES).join('|')}", "dots": "air" (colored by the air) | "white" | "#rrggbb", "camera": { …, "move": "${Object.keys(MOVES).join('|')}", "amount": 0.1-3 }.
- "theme": "${Object.keys(THEMES).join('|')}" (the colors around the picture).
- "style": { "font": "${Object.keys(FONTS).join('|')}", "caps": true, "titleSize": 0.5-1.5, "titleColor", "lineColor", "labelColor", "numberColor", "accent", "win" (winner mark), "back", "back2", "sky", "strip" (#rrggbb), "titleAt": "top|bottom", "titleAlign": "left|center", "titleLook": "${Object.keys(TITLES).join('|')}", "labelSize": 0.6-1.4, "round": 0-60 (corner rounding), "line": false (no line under the title), "nameAt": "${Object.keys(NAME_AT).join('|')}", "nameSize": 0.5-3, "logo": true (the saved logo), "badge": "short tag", "clock": false, "scale": false, "print": false, "ring": false, "grid": false (hide those parts) }.
- "intro" and "ending": { "text": "big words", "line": "small words", "for": 0.5-6 s, "look": "${Object.keys(CARD_LOOKS).join('|')}", "color": "#rrggbb" } (a card before or after the air).
- "stickers": [{ "kind": "${Object.keys(STICKERS).join('|')}", "on": "thing id" | "spot" (the measuring point) | [x, y, z], "point": [x, y, z] (optional: a spot on that thing, in metres from its own middle at the floor, before "turn" and "size"; leave out to point at the middle of it), "text": "words or an emoji" (a name tag without words shows the name of its thing), "side": 0-3 (which version; leave out for all), "at": s, "for": s, "size": 0.1-6, "color": "#rrggbb", "angle": -180-180 (where an arrow comes from: 0 above, 90 right) }] (up to 24). The user can drag them with the mouse.
- "sound": { "start": "${Object.keys(SOUNDS.start).join('|')}", "result": "${Object.keys(SOUNDS.result).join('|')}", "pop": false, "tick": false, "wind": 0-1 }.

Rules: real sizes, real powers and real speeds (look them up); only claim what the numbers show; one clear question per clip; with a sheet, put it through the thing being measured (a person's head). Rooms need 30-120 s of run time; in the wind, the air should pass the thing about 25 times (a car at 60 mph: 1.5 s, something the size of a fist: 0.1 s, a building: 30 s). No engine exhaust or fires with people in closed rooms, no real people, brands or movie characters.`;
export const promptFor = (scene) => `Write me a clip for AirflowLab's Clip Studio (a real 3D airflow simulation that makes short comparison videos). Reply with one JSON code block I can paste into the app.\n\n${GUIDE}\n\nThings (with their settings):\n${catalogText()}\n\nThe clip I have open now:\n${JSON.stringify(scene)}\n\nMy idea: `;
