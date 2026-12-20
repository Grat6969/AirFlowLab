// The library: about 3,000 ready-made 3D things (animals, cars, furniture, food...) at their real
// size, from free collections. The app downloads it once (airflow_lab/library.py); this finds
// things in it, shows their pictures and turns them into shapes the air flows around.
// In a clip a library thing is { what: 'model:@<id>', label: <its name> }.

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
export function rate(words, name, more = '', group = '') {
  if (!words.length) return 1;
  const names = wordsOf(name), others = String(more).split(/\s+/).filter(Boolean), kinds = String(group).split(/\s+/).filter(Boolean), main = head(name); let total = 0, boost = 0;
  for (const w of words) {
    let best = 0;
    names.forEach((n, i) => { const got = n === w ? 3 : alike(n, w) ? 2.8 : n.startsWith(w) ? 2 : 0; if (got) best = Math.max(best, got - 0.1 * Math.min(i, 5)); });
    if (!best) best = others.some(o => alike(o, w)) ? 1 : w.length > 3 && others.some(o => o.startsWith(w)) ? 0.6 : 0;
    if (!best && w.length > 3 && names.some(n => n.includes(w))) best = 0.4;
    if (alike(main, w)) best += 0.3;
    if (kinds.some(k => alike(k, w))) { boost = 0.5; best = best || 0.3; }
    if (!best) return 0;
    total += best;
  }
  return total + boost - 0.02 * names.length;
}
// The best matches for what was typed, best first; with no words, everything (in a category if given).
export function findThings(text, group = null, limit = 120) {
  const words = wordsOf(text), out = [];
  LIB.rows.forEach((t, i) => { if (group && t.group !== group) return; const r = rate(words, t.name, t.words, LIB.groupOf.get(t.group)?.words); if (r) out.push([r, i, t]); });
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
export function thingFor(row) { const t = { what: 'model:@' + row.id, label: row.name }; if (row.y) t.y = row.y; if (row.heat) t.heat = { ...row.heat }; return t; }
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
