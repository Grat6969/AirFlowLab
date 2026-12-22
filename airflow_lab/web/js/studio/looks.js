// How a clip looks and sounds: everything a channel wants as its own and the air doesn't care
// about. Every field is optional. A clip that has none of them is drawn exactly as before, and
// none of them ever reaches the simulation (see bare() below).

import { THINGS } from './things.js';

const HEX = /^#[0-9a-f]{6}$/i;
const num = (v, lo, hi) => { v = typeof v === 'string' && v.trim() !== '' ? +v : v; return typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined; }, str = (n) => (v) => (typeof v === 'string' ? v.slice(0, n) : undefined), hex = (v) => (HEX.test(v || '') ? v.toLowerCase() : undefined), one = (list) => (v) => (list.includes(v) ? v : undefined), range = (lo, hi) => (v) => num(v, lo, hi), flag = (want) => (v) => (v === want ? v : undefined);

// ---------- what there is to choose from ----------
// Fonts that come with the app (Rubik) or with Windows. A font that is missing falls back to the next one.
export const FONTS = {
  rubik: ['Rubik', '"Rubik", "Segoe UI Black", "Segoe UI", sans-serif'], clean: ['Clean', '"Segoe UI", system-ui, sans-serif'], impact: ['Meme', 'Impact, "Anton", "Arial Narrow", sans-serif'], comic: ['Comic', '"Comic Sans MS", "Comic Neue", cursive'], poster: ['Poster', '"Arial Black", "Archivo Black", sans-serif'],
  narrow: ['Narrow', '"Bahnschrift SemiBold Condensed", "Bahnschrift", "Roboto Condensed", "Arial Narrow", sans-serif'], news: ['Newspaper', 'Georgia, "Times New Roman", serif'], type: ['Typewriter', '"Courier New", Consolas, monospace'], marker: ['Marker', '"Segoe Print", "Ink Free", "Bradley Hand", cursive'],
};
export const PALETTES = { heat: 'Cold to hot', speed: 'Rainbow', ember: 'Ember', thermal: 'Heat camera', neon: 'Neon', candy: 'Candy', ocean: 'Ocean', ice: 'Ice', sunset: 'Sunset', gold: 'Black and gold', viridis: 'Easy on every eye', toxic: 'Toxic', mono: 'Black and white', smoke: 'Smoke', pressure: 'Push and pull' };
export const SHAPES = { trail: 'Streaks', dot: 'Dots', bubble: 'Bubbles', arrow: 'Arrows' };
export const FINISHES = { matte: 'Dull', metal: 'Shiny', glass: 'Glass', glow: 'Glowing' };
export const WALLS = { plain: 'Plain', brick: 'Brick', tile: 'Tiles', stripe: 'Stripes', panel: 'Wood panels', dots: 'Dots' };
export const MOVES = { sway: 'Gentle sway', still: 'Still', orbit: 'Walk around it', push: 'Move in', pull: 'Pull back', rise: 'Rise up', dive: 'Come down' };
export const TITLES = { plain: 'Plain', shadow: 'Shadow', outline: 'Outline', box: 'On a bar' };
export const NAME_AT = { right: 'Bottom right', left: 'Bottom left', top: 'Above the title', picture: 'On the picture' };
export const HATS = { none: 'None', cap: 'Cap', cowboy: 'Cowboy hat', party: 'Party hat', beanie: 'Beanie', top: 'Top hat', chef: "Chef's hat", hard: 'Hard hat', santa: 'Santa hat' };
export const HAIR = { none: 'None', short: 'Short', long: 'Long', bun: 'Bun', curly: 'Curly' };
export const STICKERS = { arrow: 'Arrow', emoji: 'Emoji', ring: 'Circle', text: 'Name tag' };
export const CARD_LOOKS = { dim: 'Over the picture', solid: 'Plain color' };
export const SOUNDS = { start: { none: 'Nothing', whoosh: 'Whoosh', riser: 'Rising hum', click: 'Click' }, result: { none: 'Nothing', chime: 'Chime', tada: 'Ta-da', drum: 'Drum roll', sad: 'Sad trombone', boing: 'Boing' } };

// ---------- checking ----------
const place3 = (v) => (Array.isArray(v) && v.length === 3 ? v.map(q => num(q, -400, 400) ?? 0) : undefined);
const take = (raw, rules) => { const o = {}; if (raw && typeof raw === 'object') for (const [k, f] of Object.entries(rules)) { const v = raw[k] === undefined || raw[k] === null ? undefined : f(raw[k]); if (v !== undefined) o[k] = v; } return o; };
const STYLE = {
  font: one(Object.keys(FONTS)), caps: flag(true), titleSize: range(0.5, 1.5), titleColor: hex, lineColor: hex, titleAt: one(['top', 'bottom']), titleAlign: one(['left', 'center']), titleLook: one(Object.keys(TITLES)), labelColor: hex, numberColor: hex, labelSize: range(0.6, 1.4),
  accent: hex, win: hex, back: hex, back2: hex, sky: hex, strip: hex, round: range(0, 60), line: flag(false), nameAt: one(Object.keys(NAME_AT)), nameSize: range(0.5, 3), logo: flag(true), clock: flag(false), scale: flag(false), print: flag(false), ring: flag(false), grid: flag(false), badge: str(24),
};
const CARD = { text: str(120), line: str(120), for: range(0.5, 6), look: one(Object.keys(CARD_LOOKS)), color: hex }, STICKER = { kind: one(Object.keys(STICKERS)), on: (v) => (Array.isArray(v) ? place3(v) : str(40)(v)), point: (v) => place3(v), text: str(40), side: range(0, 3), at: range(0, 90), for: range(0.3, 90), size: range(0.1, 6), color: hex, angle: range(-180, 180) };
const SOUND = { start: one(Object.keys(SOUNDS.start)), result: one(Object.keys(SOUNDS.result)), pop: flag(true), tick: flag(true), wind: range(0, 1) };
// a color scale of one's own: 2 to 8 colors from low to high, as "#rrggbb,#rrggbb"
export const ownScale = (v) => { const l = typeof v === 'string' ? v.split(',').map(q => q.trim().toLowerCase()) : []; return l.length >= 2 && l.length <= 8 && l.every(q => HEX.test(q)) ? l.join(',') : null; };
const put = (o, k, v) => { if (v !== undefined && (typeof v !== 'object' || Array.isArray(v) ? !Array.isArray(v) || v.length : Object.keys(v).length)) o[k] = v; };
export const thingLooks = (t) => take(t, { color: hex, finish: one(Object.keys(FINISHES)) });
// raw: a clip as it came in, out: the checked one. Adds only what is there.
export function checkLooks(raw, out) {
  const p = raw.place || {}, w = raw.show || {}, c = w.camera || {}; Object.assign(out.place, take(p, { floorColor: hex, wallStyle: one(Object.keys(WALLS).slice(1)) }));
  const scale = ownScale(w.scale); if (scale) out.show.scale = scale; else if (typeof w.scale === 'string' && w.scale in PALETTES) out.show.scale = w.scale;
  Object.assign(out.show, take(w, { size: range(0.3, 4), trail: range(0.1, 3), shape: one(Object.keys(SHAPES)), dots: (v) => (v === 'white' || v === 'air' ? v : hex(v)) })); Object.assign(out.show.camera, take(c, { move: one(Object.keys(MOVES)), amount: range(0.1, 3) }));
  put(out, 'style', take(raw.style, STYLE)); if (raw.intro) put(out, 'intro', { for: 1.5, ...take(raw.intro, CARD) }); if (raw.ending) put(out, 'ending', { for: 2, ...take(raw.ending, CARD) }); put(out, 'sound', take(raw.sound, SOUND));
  put(out, 'stickers', (Array.isArray(raw.stickers) ? raw.stickers : []).slice(0, 24).map(q => take(q, STICKER)).filter(q => q.kind && q.on !== undefined).map(q => ({ ...q, ...(q.side !== undefined ? { side: Math.round(q.side) } : {}) })));
}

// ---------- what the air never sees ----------
const LOOK_OPTS = (what) => Object.entries(THINGS[what]?.opts || {}).filter(([, o]) => o.kind === 'color' || o.look).map(([k]) => k);
const bareThing = (t, what = t.what) => { const { color, finish, label, ...q } = t; void color; void finish; void label; if (q.opts) { q.opts = { ...q.opts }; for (const k of LOOK_OPTS(what)) delete q.opts[k]; if (!Object.keys(q.opts).length) delete q.opts; } return q; };
const barePlace = (p) => { const { wallColor, wallStyle, floor, floorColor, ...q } = p; void wallColor; void wallStyle; void floor; void floorColor; return q; };
// the clip without its looks: two clips with the same bare() have the same air
export function bare(s) { const what = new Map(s.things.map(t => [t.id, t.what])); return [barePlace(s.place), s.things.map(t => bareThing(t)), s.sides.map(q => [Object.entries(q.change).map(([id, c]) => [id, id === 'place' ? barePlace(c) : bareThing(c, what.get(id))]).filter(([, c]) => Object.keys(c).length), q.add.map(t => bareThing(t))])]; }
// and only the looks of the things and the place
export const dressOf = (s) => [s.place.wallColor, s.place.wallStyle, s.place.floor, s.place.floorColor, [...s.things, ...s.sides.flatMap(q => q.add)].map(t => [t.id, t.color, t.finish, t.label, t.opts]), s.sides.map(q => q.change)];

// ---------- ready-made looks ----------
// What a click on one of them sets. theme: the colors around the picture (frame.js)
export const READY = {
  night: { label: 'Night', theme: 'night' }, lab: { label: 'Laboratory', theme: 'lab' }, blueprint: { label: 'Blueprint', theme: 'blueprint', style: { font: 'narrow', grid: undefined }, scale: 'ice' }, sunset: { label: 'Sunset', theme: 'sunset', scale: 'sunset' },
  cartoon: { label: 'Cartoon', theme: 'cartoon', style: { font: 'comic', titleLook: 'outline' }, scale: 'speed', show: { size: 1.6 } }, thermal: { label: 'Heat camera', theme: 'black', style: { font: 'type' }, scale: 'thermal' }, neon: { label: 'Neon', theme: 'neon', style: { font: 'poster' }, scale: 'neon', show: { opacity: 0.8 } }, paper: { label: 'Newspaper', theme: 'paper', style: { font: 'news' } },
  candy: { label: 'Candy', theme: 'candy', style: { font: 'rubik' }, scale: 'candy' }, gold: { label: 'Black and gold', theme: 'black', style: { font: 'news', accent: '#f2c84b' }, scale: 'gold' }, meme: { label: 'Meme', theme: 'black', style: { font: 'impact', caps: true, titleLook: 'outline' } }, ocean: { label: 'Deep sea', theme: 'ocean', scale: 'ocean' },
};

// ---------- my style ----------
const SHOW_KEYS = ['dots', 'haze', 'opacity', 'size', 'trail', 'shape'], CAM_KEYS = ['move', 'amount', 'orbit', 'lens'], PLACE_KEYS = ['wallColor', 'wallStyle'], only = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]));
// The look of a clip, to use on others. old: the style saved before, whose colors for other kinds of air are kept.
export function takeStyle(s, old = null) {
  return { v: 1, theme: s.theme, ...(s.style ? { style: s.style } : {}), show: only(s.show, SHOW_KEYS), camera: only(s.show.camera, CAM_KEYS), place: only(s.place, PLACE_KEYS), scales: { ...(old?.scales || {}), [s.show.what]: s.show.scale }, ...(s.sound ? { sound: s.sound } : {}), ...(s.intro ? { intro: { ...s.intro, text: '', line: '' } } : {}), ...(s.ending ? { ending: s.ending } : {}) };
}
// Put a style on a clip. keep: what the clip sets itself stays (a clip that is new); else the style wins.
export function applyStyle(raw, st, { keep = false, what = null } = {}) {
  if (!st || typeof st !== 'object') return raw; const s = JSON.parse(JSON.stringify(raw)), mix = (a, b) => (keep ? { ...b, ...(a || {}) } : { ...(a || {}), ...b }); if (!keep || !s.theme) s.theme = st.theme || s.theme; if (st.style) s.style = keep ? mix(s.style, st.style) : st.style; else if (!keep) delete s.style;
  s.show = mix(s.show, st.show || {}); s.show.camera = mix(s.show.camera, st.camera || {}); s.place = mix(s.place, st.place || {}); const w = what || s.show.what || (s.place?.type === 'road' || s.place?.type === 'tunnel' ? 'speed' : 'heat'); if (st.scales?.[w] && (!keep || !s.show.scale)) s.show.scale = st.scales[w]; for (const k of ['sound', 'intro', 'ending']) if (st[k]) s[k] = keep ? s[k] || st[k] : st[k]; else if (!keep) delete s[k]; return s;
}
// Back to how clips look when nobody changed anything
export function plainLook(raw) { const s = JSON.parse(JSON.stringify(raw)); for (const k of ['style', 'sound', 'intro', 'ending', 'stickers']) delete s[k]; s.theme = 'night'; for (const k of [...SHOW_KEYS, 'scale']) delete s.show[k]; for (const k of ['move', 'amount', 'orbit', 'lens']) delete s.show.camera[k]; for (const k of PLACE_KEYS) delete s.place[k]; return s; }
