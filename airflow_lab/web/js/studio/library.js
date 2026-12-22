// The library: about 3,000 ready-made 3D things (animals, cars, furniture, food...) at their real
// size, from free collections. The app downloads it once (airflow_lab/library.py); this finds
// things in it, shows their pictures and turns them into shapes the air flows around.
// In a clip a library thing is { what: 'model:@<id>' }; its name comes from the library.

import { unpackThing } from './mesh.js';

const TOKEN = globalThis.document?.querySelector('meta[name=app-token]')?.content || '';
async function call(method, path, kind = 'json') {
  const r = await fetch(path, { method, headers: { 'X-Token': TOKEN, ...(method === 'POST' ? { 'Content-Type': 'application/json' } : {}) }, body: method === 'POST' ? '{}' : undefined });
  if (!r.ok) { let m = `${r.status} ${r.statusText}`; try { m = (await r.json()).error || m; } catch { /* not JSON */ } throw new Error(m); }
  return kind === 'json' ? r.json() : r.arrayBuffer();
}

export const LIB = { ready: false, rows: [], byId: new Map(), groups: [], groupOf: new Map(), credits: [], sources: {}, version: '' };
export const isLibrary = (what) => typeof what === 'string' && what.startsWith('model:@');
export const idOf = (what) => (isLibrary(what) ? what.slice(7) : null);

// ---------- getting it ----------
export const libraryState = () => call('GET', '/api/library/state');
export const getLibrary = () => call('POST', '/api/library/get');
let loading = null;
export function loadLibrary() {
  return (loading ||= call('GET', '/api/library/index').then((d) => {
    LIB.rows = d.things; LIB.groups = d.groups.map(([key, label, words]) => ({ key, label, words })); LIB.groupOf = new Map(LIB.groups.map(g => [g.key, g]));
    LIB.byId = new Map(d.things.map(t => [t.id, t])); LIB.credits = d.credits; LIB.sources = d.sources; LIB.version = String(d.version); LIB.ready = true; return LIB;
  }).catch((e) => { loading = null; throw e; }));
}
// Download it if needed, telling onProgress(got, size) on the way; resolves once it can be used.
export async function ensureLibrary(onProgress = () => {}) {
  let st = await libraryState();
  if (st.state !== 'ready') {
    if (st.state !== 'getting') st = await getLibrary();
    while (st.state === 'getting') { onProgress(st.got, st.size); await new Promise(r => setTimeout(r, 400)); st = await libraryState(); }
    if (st.state !== 'ready') throw new Error(st.error || "The library couldn't be downloaded.");
  }
  onProgress(st.size, st.size); return loadLibrary();
}

// ---------- finding things (the same rules as score() in airflow_lab/library.py) ----------
const wordsOf = (s) => String(s || '').toLowerCase().match(/[a-z0-9]+/g) || [];
function forms(w) {
  const out = new Set([w]);
  if (w.length > 3 && w.endsWith('s')) { out.add(w.slice(0, -1)); if (w.endsWith('es')) out.add(w.slice(0, -2)); if (w.endsWith('ies')) out.add(w.slice(0, -3) + 'y'); }
  if (w.endsWith('men')) out.add(w.slice(0, -3) + 'man');
  const f = [...out].filter(x => x.length > 2); return f.length ? f : [w];
}
const alike = (a, b) => a === b || forms(a).some(x => forms(b).includes(x));
// the word a name is about: "Table coral" is a coral, "Coffee table, gray" a table
export function head(name) { const f = wordsOf(String(name).toLowerCase().split(/,| with | in | on | of | for | from /)[0]); return f.length ? f[f.length - 1] : ''; }
export function rate(words, name, more = '', group = '', loose = false) {
  if (!words.length) return 1;
  const names = wordsOf(name), others = String(more).split(/\s+/).filter(Boolean), kinds = String(group).split(/\s+/).filter(Boolean), main = head(name); let total = 0, boost = 0;
  for (const w of words) {
    let best = 0;
    // the word it is about counts most; a word describing it ("Dinosaur nest") less
    names.forEach((n, i) => { const got = alike(n, w) ? (n === main ? (n === w ? 3 : 2.8) : 1.6) : n.startsWith(w) ? (n === main ? 1.4 : 1.2) : 0; if (got) best = Math.max(best, got - 0.1 * Math.min(i, 5)); });
    best = Math.max(best, others.some(o => alike(o, w)) ? 2 : w.length > 3 && others.some(o => o.startsWith(w)) ? 0.8 : 0);
    if (!best && w.length > 3 && names.some(n => n.includes(w))) best = 0.4;
    if (kinds.some(k => alike(k, w))) { boost = 0.5; best = best || 0.3; }
    if (!best && !loose) return 0;
    total += best;
  }
  return total ? total + boost - 0.02 * names.length : 0;
}
// The best matches for what was typed, best first; with no words, everything (in a category if given).
export function findThings(text, group = null, limit = 120) {
  const words = wordsOf(text); let out = [];
  for (const loose of [false, true]) { // nothing fits every word ("big dog")? then the best fits for some of them
    out = []; LIB.rows.forEach((t, i) => { if (group && t.group !== group) return; const r = rate(words, t.name, t.words, LIB.groupOf.get(t.group)?.words, loose); if (r) out.push([r, i, t]); });
    if (out.length || words.length < 2) break;
  }
  return out.sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, limit).map(q => q[2]);
}

// ---------- using them ----------
export const pictureUrl = (id) => `/api/library/picture/${encodeURIComponent(id)}?v=${encodeURIComponent(LIB.version)}&token=${encodeURIComponent(TOKEN)}`;
const shapes = new Map();
export function shapeOf(id) {
  if (!shapes.has(id)) shapes.set(id, call('GET', `/api/library/shape/${encodeURIComponent(id)}`, 'buffer').then(unpackThing).catch((e) => { shapes.delete(id); throw e; }));
  return shapes.get(id);
}
// What goes into the clip for a library thing; warm things (people, animals, TVs...) bring their heat.
// No label: its name comes from the library, so it reads right in sentences ("a police car").
export function thingFor(row) { const t = { what: 'model:@' + row.id }; if (row.y) t.y = row.y; if (row.heat) t.heat = { ...row.heat }; return t; }
// How it is fixed in real life: 'wall' (a clock, a cabinet), 'ceiling' (a lamp), or null: it just stands there. y: how high its bottom usually is, tall: how high the thing is
export function mountOf(what) { const r = LIB.byId.get(idOf(what)); if (!r?.y) return null; return { at: r.group === 'lights' && r.y + r.size[1] > 2.3 ? 'ceiling' : 'wall', y: r.y, tall: r.size[1] }; }
export const nameOf = (what) => LIB.byId.get(idOf(what))?.name || null;

// ---------- credits: the CC BY collections want their name next to the video ----------
const FREE = new Set(['CC0', 'public domain']);
export function libraryIds(scene) { const ids = new Set(); for (const t of [...(scene.things || []), ...(scene.sides || []).flatMap(q => q.add || [])]) { const id = idOf(t.what); if (id) ids.add(id); } return [...ids]; }
export function creditsOf(ids) {
  const by = new Map();
  for (const id of ids) { const r = LIB.byId.get(id), c = r && LIB.credits[r.by]; if (!c || FREE.has(c.lic)) continue; if (!by.has(r.by)) by.set(r.by, { ...c, source: LIB.sources[c.src]?.[0] || '', names: [] }); by.get(r.by).names.push(r.name.replace(/,? \d+$/, '')); }
  return [...by.values()];
}
// "3D models (simplified): Cow by Polyfork (CC BY 4.0); Couch, gray by Scopia via Sweet Home 3D (CC BY 3.0)"
export function creditText(ids, short = false) {
  const list = creditsOf(ids); if (!list.length) return '';
  if (short) return '3D models: ' + [...new Set(list.map(c => `${c.by} (${c.lic})`))].join(', ');
  return '3D models (simplified): ' + list.map(c => { const names = [...new Set(c.names)]; return `${names.slice(0, 4).join(', ')}${names.length > 4 ? ' and more' : ''} by ${c.by}${c.source && c.source !== c.by ? ' via ' + c.source : ''} (${c.lic})`; }).join('; ') + '.';
}

// ---------- the library part of the "Add something" window ----------
const COVER = { animals: 'Cow', sea: 'Great white shark', bugs: 'Ladybug', dinos: 'T. rex', people: 'Man in a suit', monsters: 'Crystal dragon', cars: 'Police car', planes: 'Airliner', space: 'Space shuttle', furniture: 'Couch, gray', kitchen: 'Refrigerator, gray', food: 'Whole pizza', bath: 'Bathtub, white', lights: 'Lamp, white', tech: 'White laptop', clothes: 'Sneakers', music: 'Acoustic guitar', toys: 'Rocking horse', lab: 'Hospital bed, white', tools: 'Cement mixer on a stand', yard: 'Canvas tent', farm: 'Barn', plants: 'Big tree', street: 'Fire hydrant, red', buildings: 'Suburban house 1', doors: 'Exterior door, red', castle: 'Overflowing treasure chest', holiday: 'Christmas tree, green' };
const el = (tag, attrs = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v === null || v === undefined || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c instanceof Node ? c : String(c)); return e; };
// "8 ft long", "1.8 m tall": the biggest side, in the clip's units
export function sizeText(size, units) {
  const [w, h, d] = size, big = Math.max(w, h, d), word = big === h && h > 1.05 * Math.max(w, d) ? 'tall' : big === w && w > 1.05 * d ? 'wide' : 'long';
  if (units === 'us') { const ft = big * 3.28084; return ft < 1 ? `${Math.max(1, Math.round(ft * 12))} in ${word}` : `${ft < 10 ? +ft.toFixed(1) : Math.round(ft)} ft ${word}`; }
  return big < 1 ? `${Math.max(1, Math.round(big * 100))} cm ${word}` : `${big < 10 ? +big.toFixed(1) : Math.round(big)} m ${word}`;
}
let style = false;
function addStyle() {
  if (style || !globalThis.document) return; style = true;
  document.head.append(el('style', {}, `.lib-note { color: var(--soft); margin: 4px 0 12px; } .lib-bar { height: 8px; border-radius: 4px; background: var(--raise2); overflow: hidden; margin: 6px 0 12px; } .lib-bar i { display: block; height: 100%; background: var(--accent); width: 0; transition: width .3s; }
.lib-head { display: flex; align-items: baseline; gap: 10px; margin: 16px 0 10px; } .lib-head h3 { margin: 0; } .lib-head span { color: var(--dim); }
.pickers .lib-card img { background: #10151d; object-fit: contain; } .pickers .lib-card small { display: block; color: var(--dim); font-size: 12px; padding: 0 8px 7px; } .pickers .lib-card span { padding-bottom: 2px; }`));
}
// part.show(text, browsing): text typed in the search box; browsing: the "More things" chip is on.
export function libraryPart({ onPick, units = 'metric', limit = 90 }) {
  addStyle(); const box = el('div', { class: 'lib' }); let text = '', browsing = false, group = null, failed = '', got = [0, 1];
  const card = (t) => el('button', { type: 'button', class: 'lib-card', title: `${t.name} (${LIB.groupOf.get(t.group)?.label || ''})`, onclick: () => onPick('model:@' + t.id, t) }, el('img', { src: pictureUrl(t.id), alt: '', loading: 'lazy', decoding: 'async', width: 192, height: 144 }), el('span', {}, t.name), el('small', {}, sizeText(t.size, units)));
  const tile = (g) => { const rows = LIB.rows.filter(t => t.group === g.key), c = rows.find(t => t.name === COVER[g.key]) || rows[0]; return el('button', { type: 'button', class: 'lib-card', onclick: () => { group = g.key; draw(); } }, el('img', { src: pictureUrl(c.id), alt: '', loading: 'lazy', width: 192, height: 144 }), el('span', {}, g.label), el('small', {}, `${rows.length} things`)); };
  const head = (title, note, back) => el('div', { class: 'lib-head' }, back ? el('button', { type: 'button', onclick: back }, '‹ Back') : null, el('h3', {}, title), note ? el('span', {}, note) : null);
  function draw() {
    box.replaceChildren(); const q = text.trim();
    if (!LIB.ready) {
      if (!q && !browsing) return;
      if (failed) { box.append(head('More things'), el('p', { class: 'lib-note' }, `The library of ready-made things couldn't be downloaded: ${failed}`), el('button', { type: 'button', onclick: () => { failed = ''; start(); draw(); } }, 'Try again')); return; }
      box.append(head('More things'), el('p', { class: 'lib-note' }, `Getting about 3,000 more things to add, only this once (${Math.round(got[0] / 1e6)} of ${Math.round(got[1] / 1e6) || 44} MB)...`), el('div', { class: 'lib-bar' }, el('i', { style: `width:${Math.round(100 * got[0] / Math.max(1, got[1]))}%` }))); return;
    }
    if (q) { const all = findThings(q, null, 2000); if (!all.length) { box.append(head('More things', 'nothing by that name')); return; } box.append(head('More things', all.length > limit ? `best ${limit} of ${all.length}` : `${all.length}`), el('div', { class: 'pickers' }, all.slice(0, limit).map(card))); return; }
    if (!browsing) return;
    if (group) { const g = LIB.groupOf.get(group), rows = findThings('', group, 5000); box.append(head(g.label, `${rows.length} things`, () => { group = null; draw(); }), el('div', { class: 'pickers' }, rows.map(card))); return; }
    box.append(head('More things', `${LIB.rows.length.toLocaleString('en-US')} ready-made things at their real size`), el('div', { class: 'pickers' }, LIB.groups.map(tile)));
  }
  let started = false; function start() { if (started && !failed) return; started = true; ensureLibrary((a, b) => { got = [a, b]; if (!LIB.ready) draw(); }).then(() => draw()).catch((e) => { failed = e.message; started = false; draw(); }); }
  box.show = (q, more) => { if (q !== text) group = null; text = q || ''; browsing = !!more; if (!LIB.ready) start(); draw(); };
  box.reset = () => { group = null; draw(); }; start(); return box;
}
