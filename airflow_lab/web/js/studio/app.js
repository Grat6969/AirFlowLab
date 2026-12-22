// Clip Studio window: pick or build a clip, see it live, make the video, post it. This file holds
// the open clip and runs the simulation. What is on the panels is in pick.js, change.js, parts.js
// and make.js, which get everything they need from the `app` object at the end.

import { openGPU, Flow } from './flow.js';
import { Renderer } from './render.js';
import { Director, autoParticles } from './director.js';
import { checkScene, buildSide, sideOf, sharedDomain, DETAIL, SPOT, MAX_PARTICLES } from './scene.js';
import { brief, costOf, cellsFor, liveCells } from './effort.js';
import { THINGS } from './things.js';
import { FORMATS } from './frame.js';
import { IDEAS } from './ideas.js';
import { makeMovie, mixSound } from './movie.js';
import { importModel } from './mesh.js';
import { Plan } from './plan.js';
import { Hands, openingOf, pinOf } from './hands.js';
import { captionFor, hashtagsFor, setupNotes } from './post.js';
import { $, h, fill, button, toggle, dialog, toast, rememberIn, typing, icon, popButton } from '../ui.js';
import { lenText } from '../units.js';
import { inSentence, swapWords, allThings, versionName, starOf } from './explain.js';
import { freeSpot, toWall, keepIn, aimAt, blows, windTime, yardFor } from './placing.js';
import { advice, plainError } from './messages.js';
import { renderPick } from './pick.js';
import { renderChange, particleSliders } from './change.js';
import { renderThings } from './parts.js';
import { renderMake, renderVideos, postDialog } from './make.js';
import { modelDialog } from './model.js';
import { effectsOf } from './sounds.js';
import { applyStyle, STICKERS } from './looks.js';
import { addSomething } from './add.js';
import { LIB, ensureLibrary, loadLibrary, shapeOf, thingFor, nameOf, idOf, isLibrary, mountOf, libraryState, getLibrary } from './library.js';
import { openHelp, welcome, tourStudio } from './guide.js';
import { startUpdates, restarted } from '../updates.js';

// ---------- small helpers ----------
const clone = (v) => JSON.parse(JSON.stringify(v)), TOKEN = $('meta[name=app-token]').content;
export async function api(method, path, body, type = 'application/json') {
  const raw = body instanceof Blob || body instanceof ArrayBuffer; const r = await fetch(path, { method, headers: { 'X-Token': TOKEN, ...(body !== undefined ? { 'Content-Type': raw ? 'application/octet-stream' : type } : {}) }, body: body === undefined ? undefined : raw ? body : JSON.stringify(body) });
  const j = await r.json().catch(() => ({})); if (restarted(r.status, j.error)) return new Promise(() => {}); if (!r.ok) throw new Error(j.error || `Error ${r.status}`); return j;
}
const log = (m) => api('POST', '/api/log', { message: 'studio: ' + m }).catch(() => {});
// The line under the picture. cls: '' news, 'ok' done, 'bad' something to know (amber, never alarming). act: [label, what it does]
const status = (t, cls = '', act = null) => { const e = $('#status'); fill(e, t, act && t && ' ', act && h('button', { type: 'button', class: 'link', onclick: act[1] }, act[0])); e.className = 'status ' + cls; };
// Something went wrong: say it plainly, keep the technical words one click away.
const oops = (e, doing = '') => { log(e.stack || e.message); const q = plainError(e, doing); status(q.text, 'bad', q.detail ? ['What happened?', () => { const close = dialog('What happened', h('p', {}, 'This is the message the app got. It is in the log file too, in case you want to show it to Claude.'), h('p', { class: 'note' }, q.detail), h('div', { class: 'btns' }, button('OK', () => close(), { look: 'go' }))); }] : null); };
const mmss = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} seconds` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} hours`);

// ---------- state ----------
// step: pick, change or make. page: the open page of the Change panel. file: where the open clip is saved (id null: nowhere yet).
// swap: the thing that the next one picked will replace. shown: what the player shows ({ kind: 'look' | 'video', id })
const S = { scene: null, side: -1, sel: null, step: 'pick', page: null, file: { id: null, name: '' }, ideaId: null, dirty: false, swap: null, safe: false, blocks: false, models: {}, modelInfo: {}, settings: { handle: '', tags: '', format: 'vertical', fps: 30, rate: 0, live: null, big: 0, music: 0.8, voice: 1, wind: 0, chime: 0, more: '', seen: '', last: '' }, clips: [], videos: [], queue: [], job: null, shown: null, hist: [], redo: [], lastEdit: 0, audio: { music: null, voice: null } };
const E = { gpu: null, renderer: null, preview: null, busy: false, again: false, trial: null, sides: null };
const makeCanvas = (w, hh) => new OffscreenCanvas(w, hh);
const env = { makeCanvas, toDrawable: (px, w, hh) => { const c = new OffscreenCanvas(w, hh); c.getContext('2d').putImageData(new ImageData(px instanceof Uint8ClampedArray ? px : new Uint8ClampedArray(px.buffer, px.byteOffset, w * hh * 4), w, hh), 0, 0); return c; } };
const saveSettings = (() => { let t; return () => { clearTimeout(t); t = setTimeout(() => api('POST', '/api/studio/settings', S.settings).catch(() => {}), 400); }; })();
const known = (k) => S.settings.seen.split(',').includes(k), saw = (k) => { if (!known(k)) { S.settings.seen = [...S.settings.seen.split(',').filter(Boolean), k].join(','); saveSettings(); } };

async function open(raw, { id = null, name = null, idea = null, say = '', cls = '' } = {}) {
  await keepClip(); await loadModelsFor(raw); const { scene, notes } = checkScene(raw, S.models); if (!raw.units && S.settings.units) scene.units = S.settings.units; if (name) scene.name = name; if (!scene.name) scene.name = scene.title; letGo(); S.scene = scene; S.file = { id, name: scene.name }; S.ideaId = idea; S.dirty = false; S.side = -1; S.sel = null; S.swap = null; S.hist = []; S.redo = []; S.settings.last = id || (idea ? 'idea:' + idea : ''); saveSettings(); savedNote(id ? 'Saved in My clips' : ''); showPlayer(null); renderAll(); preview(); if (scene.lost) status(''); else status(notes.length ? notes.join(' ') : say, notes.length ? 'bad' : cls);
}
// Things that could not be opened stay in the clip, unseen, until they can.
async function tryLost() { const was = S.scene; status('Opening...'); const st = await api('GET', '/api/studio/state').catch(() => null); if (st?.models) S.modelInfo = { ...st.models, ...S.modelInfo }; await loadModelsFor(was); if (S.scene !== was) return; S.scene = checkScene(clone(was), S.models).scene; renderAll(); preview(); const n = S.scene.lost; if (n) status(n.some(q => isLibrary(q.t.what)) ? "Not yet. Once the library has been downloaded it's back." : "That 3D file isn't on this PC anymore. Add it again, or take it out of the clip.", 'bad'); else { status('Everything is back.', 'ok'); autosave(); } }
// Every change goes through here: undo history, checking, redraw, saving. soft: from a slider or a text box, so the panels stay as they are.
function edit(fn, { soft = false } = {}) {
  const now = Date.now(); if (!soft || now - S.lastEdit > 900) { S.hist.push(JSON.stringify(S.scene)); if (S.hist.length > 120) S.hist.shift(); } S.lastEdit = soft ? now : 0; S.redo = []; const next = clone(S.scene), was = S.scene; fn(next); if (next.name === was.title) next.name = next.title; const { scene, notes } = checkScene(next, S.models); S.scene = scene; status(notes.join(' '), notes.length ? 'bad' : ''); if (S.side >= scene.sides.length) S.side = -1; E.trial = null; showPlayer(null); if (soft) { drawPlan(); tools(); runBar(); } else renderAll(); preview(); autosave(); if (S.job && !S.told) { S.told = true; toast('The video being made stays as it was. This change is for the next one.', { ms: 6000 }); }
}
function travel(from, to) { const j = from.pop(); if (!j) return; letGo(); to.push(JSON.stringify(S.scene)); S.scene = checkScene(JSON.parse(j), S.models).scene; S.lastEdit = 0; if (S.side >= S.scene.sides.length) S.side = -1; status(''); showPlayer(null); renderAll(); preview(); autosave(); }
const undo = () => travel(S.hist, S.redo), redo = () => travel(S.redo, S.hist);
// the things as the chosen version has them (hidden ones too)
function current() { const s = S.scene; if (S.side < 0) return s.things; const q = sideOf(s, S.side), on = new Map(q.things.map(t => [t.id, t])); return [...s.things.map(t => on.get(t.id) || { ...t, hide: true }), ...s.sides[S.side].add]; }
function editThing(id, patch, o = {}) {
  edit((s) => { const put = (t) => { const { opts, ...rest } = patch; Object.assign(t, rest); if (opts) t.opts = { ...t.opts, ...opts }; }; const base = s.things.find(t => t.id === id), side = S.side >= 0 ? s.sides[S.side] : null; if (side && !base) { const t = side.add.find(q => q.id === id); if (t) put(t); } else if (side) { const c = side.change[id] ||= {}; put(c); if (!c.opts) delete c.opts; } else if (base) { put(base); } }, o);
}

// ---------- saved by itself ----------
// Whatever is changed lands in My clips a moment later, and the last open clip comes back next time.
let saveTimer = 0, saving = Promise.resolve(); const savedNote = (t) => { $('#saved').textContent = t; };
function autosave() { S.dirty = true; savedNote('Saving...'); clearTimeout(saveTimer); saveTimer = setTimeout(keepClip, 900); }
function keepClip() {
  clearTimeout(saveTimer); if (!S.dirty || !S.scene) return saving; S.dirty = false; const f = S.file, scene = S.scene, pic = snapshot(); f.name = scene.name || scene.title;
  saving = saving.then(async () => { try { const fresh = !f.id, r = await api('POST', '/api/studio/clip', { id: f.id, name: f.name, scene, ...(pic ? { pic } : {}) }); f.id = r.id; if (f === S.file) { S.settings.last = r.id; if (fresh) S.ideaId = null; saveSettings(); if (!S.dirty) savedNote('Saved in My clips'); } await refreshClips(); } catch (e) { if (f === S.file) { S.dirty = true; savedNote('Not saved yet'); } log(e.message); } }); return saving;
}
// a small picture of the set for My clips
function snapshot() { try { const D = E.preview, q = D?.sides[0]?.eye, v = $('#view'); if (!q || S.job || !$('#player').hidden) return null; const k = v.width / D.L.W, c = document.createElement('canvas'); c.width = 176; c.height = 132; const s = Math.min(q.w / 176, q.h / 132), w = 176 * s, hh = 132 * s; c.getContext('2d').drawImage(v, (q.x + (q.w - w) / 2) * k, (q.y + (q.h - hh) / 2) * k, w * k, hh * k, 0, 0, 176, 132); const u = c.toDataURL('image/jpeg', 0.72); return u.length < 60000 ? u : null; } catch { return null; } }
addEventListener('pagehide', () => { if (S.dirty && S.scene) fetch('/api/studio/clip', { method: 'POST', keepalive: true, headers: { 'X-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify({ id: S.file.id, name: S.scene.name || S.scene.title, scene: S.scene, last: true }) }).catch(() => {}); });

// ---------- the channel's logo ----------
async function loadLogo(has = true) { if (!has) { S.logo = null; return; } try { const r = await fetch('/api/studio/logo', { headers: { 'X-Token': TOKEN } }); S.logo = r.ok ? await createImageBitmap(await r.blob()) : null; } catch { S.logo = null; } }
// any picture, kept as a PNG of at most 512 pixels
async function setLogo(file) { const b = await createImageBitmap(file), k = Math.min(1, 512 / Math.max(b.width, b.height)), c = makeCanvas(Math.max(1, Math.round(b.width * k)), Math.max(1, Math.round(b.height * k))); c.getContext('2d').drawImage(b, 0, 0, c.width, c.height); await api('POST', '/api/studio/logo', await c.convertToBlob({ type: 'image/png' })); S.logo = await createImageBitmap(c); }

// ---------- 3D models the person brought in ----------
async function decodeImage(bytes, mime) { const b = await createImageBitmap(new Blob([bytes], { type: mime })); const s = Math.min(1, 2048 / Math.max(b.width, b.height)), c = makeCanvas(Math.max(1, Math.round(b.width * s)), Math.max(1, Math.round(b.height * s))), x = c.getContext('2d'); x.drawImage(b, 0, 0, c.width, c.height); const d = x.getImageData(0, 0, c.width, c.height); return { width: c.width, height: c.height, data: d.data }; }
async function loadModelsFor(raw) { const names = new Set(JSON.stringify(raw).match(/"model:[^"]+"/g)?.map(q => JSON.parse(q).slice(6)) || []); for (const n of names) { if (S.models[n]) continue; if (n[0] === '@') { await loadLibraryThing(n.slice(1)); continue; } if (!S.modelInfo[n]) continue; try { const r = await fetch(`/api/studio/model/${encodeURIComponent(n)}`, { headers: { 'X-Token': TOKEN } }); if (!r.ok) throw new Error('missing'); const i = S.modelInfo[n]; S.models[n] = await importModel(i.file, await r.arrayBuffer(), { decodeImage, size: i.size, up: i.up }); } catch (e) { log(e.message); status(`The 3D model "${n}" could not be opened, so it is left out.`, 'bad'); } } }
// A thing from the library: downloaded once (with a progress note), then read from it.
async function loadLibraryThing(id) {
  try {
    if (!LIB.ready) { let said = 0; await ensureLibrary((got, size) => { if (got < size && Date.now() - said > 600) { said = Date.now(); status(`Getting the library of ready-made things, only this once: ${Math.round(got / 1e6)} of ${Math.round(size / 1e6)} MB...`); } }); status(''); }
    if (!LIB.byId.has(id)) throw new Error('it is not in the library'); S.models['@' + id] = await shapeOf(id);
  } catch (e) { log(e.message); status(`"${nameOf('model:@' + id) || id}" could not be opened (${e.message}), so it is left out.`, 'bad'); }
}
// What a library thing brings along when it is added: its name, its heat (people, animals, TVs...), its height off the floor.
const extrasOf = (what) => { if (!isLibrary(what)) return {}; const row = LIB.byId.get(idOf(what)); if (!row) return {}; const { what: _, ...rest } = thingFor(row); return rest; };
// Bring in a file: ask how big it is in real life, keep it, put it in the clip.
async function addModel(file) {
  status('Reading the model...'); const got = await modelDialog(file, { decodeImage, units: S.scene.units, taken: Object.keys(S.modelInfo) }).catch((e) => { status(e.message, 'bad'); return null; }); if (!got) { if ($('#status').textContent === 'Reading the model...') status(''); return; } const { name, buf, size, up, mesh } = got;
  status('Adding the model...'); try { S.models[name] = mesh; S.modelInfo[name] = { file: file.name, size, up }; await api('POST', `/api/studio/model?name=${encodeURIComponent(name)}&file=${encodeURIComponent(file.name)}&size=${size}&up=${up || ''}`, buf); await addThing('model:' + name); } catch (e) { oops(e, 'adding the model'); }
}

// ---------- the picture of the set ----------
// Live: the clip runs at low detail right in the picture, over and over, and changes go into
// the moving air. Otherwise it is a still. Both are drawn by the Director that makes the videos.
let timer = 0; function preview(wait = 180) { clearTimeout(timer); timer = setTimeout(drawSet, wait); }
const isLive = () => !!E.gpu && (S.settings.live ?? (E.gpu.software ? 0 : 1)) > 0 && !S.blocks;
const view = () => $('#view').getContext('2d');
async function drawSet() {
  if (!E.gpu || S.job || !S.scene) return; if (E.busy) { E.again = true; return; } E.busy = true;
  try {
    const D = E.preview ||= new Director(E.gpu, E.renderer, env, {}), live = isLive(), blocks = S.blocks, scene = clone(S.scene), box = $('.screen'), dpr = window.devicePixelRatio || 1, big = E.big && box.clientHeight > 50, L = big ? { w: 1500, h: Math.round(1500 * box.clientHeight / box.clientWidth), top: 14, bottom: 4, side: 12, btn: 0 } : FORMATS[S.settings.format], scale = big ? Math.min(1.2, Math.max(0.4, box.clientWidth * dpr / L.w)) : Math.min(0.75, Math.max(0.35, box.clientHeight * dpr / L.h)), shape = big ? `${L.w}x${L.h}` : S.settings.format; D.models = S.models; Object.assign(D, { handle: S.settings.handle, logo: S.logo, safe: S.safe, steady: !E.show, ahead: 1 });
    const same = !E.stale && D.sides.length && D.live === live && D.shape === shape && Math.abs(D.scale - scale) < 0.02 && !blocks && !D.blocks;
    if (!(same && live && D.update(scene))) {
      await stopLive(); await D.close(); E.stale = false; Object.assign(D, { live, blocks, shape }); const size = live ? sizeUp(scene) : null, cells = blocks ? Math.min(DETAIL[scene.detail].cells, 1.4e6) : live ? Math.max(liveCells(scene, size, rate()), runsFrom(scene, size, 5e5)) : 90000;
      await D.load(scene, { format: big ? L : S.settings.format, fps: 30, cells, scale, handle: S.settings.handle, sim: live, tune: false, safe: S.safe, blocks });
      const cv = $('#view'), w = Math.round(D.L.W * scale), hh = Math.round(D.L.H * scale); if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; } await D.frame(0, view());
    }
    if (live && !E.loop) E.loop = loop(D).finally(() => { E.loop = null; });
    E.sides = D.sides.map(q => brief(q.b, q.warm)); showAdvice(D); if (!S.job) runBar();
    hands.show(D, S.sel);
  } catch (e) { oops(e, 'drawing the picture'); } finally { E.busy = false; if (E.again) { E.again = false; preview(30); } }
}
// what the set comes down to, quickly: size, fastest air, run-in
function sizeUp(scene, cells = 60000) { const sh = sharedDomain(scene, S.models); return scene.sides.map((_, k) => { const b = buildSide(scene, k, { models: S.models, cells, ...(sh || {}) }); return brief(b, scene.time.warm ?? (b.windy ? 1.5 * b.dims[0] / scene.place.wind : 0)); }); }
// the coarsest air in which every fan, AC and heater still runs; 0 when they all run anyway, or when one is covered up
function runsFrom(scene, sides, most) { if (!sides.some(s => s.stuck)) return 0; for (let c = 1.2e5; c <= most; c *= 2) if (!sizeUp(scene, c).some(s => s.stuck)) return c; return 0; }
const rate = () => S.settings.rate || 3e8, cellsOf = (detail, scene = S.scene, sides = E.sides) => cellsFor(detail, scene, sides, rate(), E.gpu.maxCells * 0.96);
let halting = false, seen = performance.now(); // seen: last time this window was in use
async function stopLive() { halting = true; await E.loop; halting = false; }
// before a video or a check: the whole card for that
async function clearStage() { while (E.busy) await rest(30); await stopLive(); await E.preview?.close(); }
const rest = (ms) => new Promise(r => setTimeout(r, ms)), tick = () => new Promise(r => { const t = setTimeout(r, 120); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
async function loop(D) {
  let k = 1, next = performance.now(), slow = 0; try {
    while (!halting) {
      const now = performance.now(); if (document.hasFocus()) seen = now; if (document.hidden || now - seen > 2500 || !$('#player').hidden || S.job) { await rest(200); next = performance.now(); continue; } // leave the card alone while something else is in use
      if (k >= D.total) { await D.meter(true); k = 0; } const t0 = performance.now(); await D.frame(k, view()); hands.draw(); slow = k ? 0.95 * slow + 0.05 * (performance.now() - t0) : slow; if (slow > 80 && D.want > 4e4 && !E.gpu.software) { slow = 0; E.stale = true; S.settings.rate = Math.round(0.6 * (S.settings.rate || 3e8)); preview(0); } // under 12 pictures a second: coarser air
      if (k % 12 === 6) D.meter(); k++; next = Math.max(next + 1000 / 30, performance.now() - 40); while (performance.now() < next - 3 && !halting) await tick();
    }
  } catch (e) { oops(e, 'running the live picture'); }
}
// What there is to say about the clip, each with a button that helps. Sizes are worked out for the video, not for the small grid of the picture.
function showAdvice(D) {
  if (!S.scene) return; const list = D.blocks ? [] : advice({ scene: S.scene, models: S.models, D, sides: E.sides, cells: cellsOf(S.scene.detail) }).slice(0, 3); fill($('#warnings'), list.map(a => h('div', { class: a.info ? 'info' : '' }, icon(a.info ? 'info' : 'warn', 18), h('span', {}, a.text), a.fixes.map(([t, fn]) => button(t, () => fn(app))))), D.blocks ? h('div', { class: 'info' }, icon('cube', 18), h('span', {}, 'This is how the air sees your things: as small blocks. Green lets some air through, orange is heated, blue is cooled, white is pushed by a fan.'), button('Back to normal', () => setBlocks(false))) : null);
}
// the card and the processor work side by side, so the slower of the two sets the pace
function takes(detail) { const n = S.scene.sides.length, frames = (S.scene.time.clip + S.scene.time.hold) * S.settings.fps; if (!E.sides || !S.settings.rate) return null; const c = cellsOf(detail); return 2 + n * (1 + c / 4e6) + Math.max(costOf(S.scene, E.sides, c) / S.settings.rate, frames * 0.011 * Math.sqrt(n)); }

// ---------- running ----------
// The row of buttons under the picture. One of them is yellow: the next thing to do.
const RUN = ['btnStop', 'btnBack', 'btnDraft', 'btnMake', 'btnNext', 'btnPost'];
function buildRunBar() {
  fill($('#runBar'), button('Stop', () => { if (S.job) { S.job.stop = true; if (E.running) E.running.stop = true; status('Stopping...'); } }, { id: 'btnStop', look: 'stop', pic: 'stop' }), button('Back to the picture', () => { showPlayer(null); status(''); preview(0); }, { id: 'btnBack', pic: 'back' }), button('Quick look', draft, { id: 'btnDraft', pic: 'eye', title: 'A fast, rough version of the video, to see how it plays. Its numbers can be off.' }), button('Make the video', make, { id: 'btnMake', pic: 'film' }), button('Make it yours', () => step('change'), { id: 'btnNext', look: 'go', pic: 'next' }), button('Post it', () => { const v = S.videos.find(q => q.id === S.shown?.id); if (v) postDialog(app, v); }, { id: 'btnPost', look: 'go', pic: 'upload' }));
  for (const id of ['btnDraft', 'btnMake']) $('#' + id).append(h('small', {}));
}
function runBar() {
  const job = !!S.job, player = !$('#player').hidden, video = player && S.shown?.kind === 'video', none = S.scene && !allThings(S.scene).length, on = job ? ['btnStop'] : video ? ['btnBack', 'btnPost'] : player ? ['btnBack', 'btnMake'] : S.step === 'pick' ? ['btnDraft', 'btnMake', 'btnNext'] : ['btnDraft', 'btnMake']; for (const id of RUN) $('#' + id).hidden = !on.includes(id);
  $('#btnMake').classList.toggle('go', !job && !video && !none && (player || S.step !== 'pick')); $('#btnNext').classList.toggle('go', !none); $('.progress').hidden = !job; $('#view').classList.toggle('busy', job); $('#btnAddThing').classList.toggle('go', !!none && S.step === 'change'); const say = (id, d) => { const t = job || !S.scene ? null : takes(d); $(`#${id} small`).textContent = t ? `about ${mmss(t)}` : ''; }; say('btnDraft', 'draft'); if (S.scene) say('btnMake', S.scene.detail);
}
const progress = (f) => { $('.progress div').style.width = `${(100 * f).toFixed(1)}%`; };
function showPlayer(url, shown = null) { const v = $('#player'), c = $('#view'); if (!url && v.hidden) return; if (v.src && v.dataset.own) URL.revokeObjectURL(v.src); v.pause(); v.hidden = !url; c.hidden = !!url; S.shown = url ? shown : null; if (url) { v.src = url; v.dataset.own = url.startsWith('blob:') ? '1' : ''; v.play().catch(() => {}); } else v.removeAttribute('src'); $('#look').classList.toggle('off', !!url); if (hands) { hands.off = !!url || !!S.job; hands.draw(); } hint(''); runBar(); }
async function soundFor(seconds, scene) { const a = S.audio, s = S.settings, tracks = [], wind = scene.sound?.wind ?? s.wind, effects = effectsOf(scene, s), lead = scene.intro?.for || 0; if (a.music) tracks.push({ buffer: a.music.buffer, gain: s.music }); if (a.voice) tracks.push({ buffer: a.voice.buffer, gain: s.voice, voice: true, start: lead + 0.2 }); return tracks.length || wind > 0 || effects.length ? mixSound(seconds, { tracks, wind, effects }) : null; }
// Make one video. Returns { movie, values, raw, cells, dx, winner, result } or null when stopped.
async function run(scene, { detail, format, fps, scale = 1, title = 'Making your video', show = true, onProgress = null }) {
  await clearStage(); const D = new Director(E.gpu, E.renderer, env, { models: S.models }), t0 = performance.now(); D.logo = S.logo; E.running = D; const v = $('#view'); let lastPaint = 0;
  try {
    status(`${title}: building the set...`); const size = sizeUp(scene), cells = Math.max(cellsOf(detail, scene, size), runsFrom(scene, size, 4e6)); await D.load(clone(scene), { format, fps, cells, scale, handle: S.settings.handle, onTune: () => { onProgress?.(0.001, 'A fast rough run first, to pick the color scale'); status(`${title}: a fast run first, to pick colors that fit...`); } }); if (S.job?.stop) return null; const sound = await soundFor(D.total / fps, scene);
    const movie = await makeMovie(D, { makeCanvas, sound, cancelled: () => S.job?.stop, onFrame: (k, n, canvas) => { const now = performance.now(), f = k / n; progress(f); onProgress?.(f); if (show && (now - lastPaint > 60 || k === n)) { lastPaint = now; const W = Math.round(canvas.width * Math.min(1, 960 / canvas.height)), H = Math.round(canvas.height * Math.min(1, 960 / canvas.height)); if (v.width !== W || v.height !== H) { v.width = W; v.height = H; } v.getContext('2d').drawImage(canvas, 0, 0, W, H); } const el = (now - t0) / 1000; status(`${title}: ${Math.round(100 * f)}%${f > 0.03 ? `, about ${mmss(el * (1 - f) / f)} left` : ''}`); } });
    if (!movie) return null; const secs = (performance.now() - t0) / 1000; S.settings.rate = Math.round(1000 * E.gpu.pace.rate); saveSettings();
    return { movie, values: D.values().map(q => q?.text ?? ''), raw: D.finals(), cells: D.sides.reduce((a, s) => a + s.b.fluidCells, 0), dx: D.sides[0].b.dx, winner: D.winner(), result: D.resultText(), report: await D.report(), seconds: secs };
  } finally { await D.close(); E.running = null; }
}
async function task(fn) { if (S.job || !E.gpu) return null; S.job = { stop: false }; S.told = false; letGo(); showPlayer(null); hands.off = true; hands.draw(); runBar(); progress(0); renderPanels(); const lock = await navigator.wakeLock?.request('screen').catch(() => null); try { return await fn(); } catch (e) { oops(e, 'making the video'); return null; } finally { lock?.release?.().catch?.(() => {}); const stopped = S.job.stop; S.job = null; hands.off = !$('#player').hidden; runBar(); renderPanels(); if (stopped) status('Stopped. Nothing was lost.'); E.stale = true; preview(60); } }
const dot = (t) => t.replace(/([^.!?])$/, '$1.');
const draft = () => task(async () => { const r = await run(S.scene, { detail: 'draft', format: S.settings.format, fps: 30, scale: 0.5, title: 'Quick look' }); if (!r) return; showPlayer(URL.createObjectURL(r.movie.blob), { kind: 'look' }); status(`Quick look: ${dot(sentence(S.scene, r) || 'done')} These numbers are rough. The real video works them out properly.`, 'ok'); });
const sentence = (scene, r) => r.result || r.values.map((v, i) => [scene.sides[i].label, v].filter(Boolean).join(' ')).join(', ');
async function makeAndSave(scene, opt) {
  const r = await run(scene, opt); if (!r) return null; const tags = hashtagsFor(scene, S.settings.tags), meta = { title: scene.title, question: scene.question, name: scene.name, scene, values: r.values, raw: r.raw, result: r.result, cells: r.cells, dx: r.dx, gpu: E.gpu.name, took: r.seconds, seconds: r.movie.seconds, width: r.movie.width, height: r.movie.height, fps: r.movie.fps, codec: `${r.movie.video} + ${r.movie.audio}`, detail: opt.detail, format: opt.format, caption: scene.caption || captionFor(scene, r.result, tags), pinned: setupNotes(scene, { values: r.values, cells: r.cells, dx: r.dx }) };
  status('Saving the video...'); const { id } = await api('POST', '/api/studio/video/new', meta); await api('POST', `/api/studio/video/${id}/file?kind=mp4`, r.movie.blob); if (r.movie.cover) await api('POST', `/api/studio/video/${id}/file?kind=jpg`, r.movie.cover); await refreshVideos(); return { ...r, id, meta };
}
const make = () => { if (S.job) return; step('make'); return task(async () => { const scene = S.scene, r = await makeAndSave(scene, { detail: scene.detail, format: S.settings.format, fps: +S.settings.fps }); if (!r) return; showPlayer(URL.createObjectURL(r.movie.blob), { kind: 'video', id: r.id }); step('make'); status(`Your video is ready. ${dot(sentence(scene, r) || 'It is in your Videos folder')}`, 'ok'); }); };
// the same clip at two detail levels, numbers only
const doubleCheck = () => task(async () => {
  const scene = S.scene, M = scene.measure, two = ['draft', scene.detail === 'draft' ? 'good' : scene.detail], got = []; if (M.what === 'none') { status('This clip has no number to check.', 'bad', ['Pick one', () => step('change', 'measure')]); return; } await clearStage();
  for (let i = 0; i < 2; i++) { const D = new Director(E.gpu, E.renderer, env, { models: S.models }); E.running = D; try { status(`Checking the numbers: ${i ? 'now with fine detail' : 'first with rough detail'}...`); const size = sizeUp(scene), fine = cellsOf(two[1], scene, size); await D.load(clone(scene), { cells: i ? fine : Math.min(cellsOf('draft', scene, size), fine / 2.5), fps: 15, scale: 0.1, tune: false }); const v = await D.numbers((k, n) => { progress((i + k / n) / 2); if (S.job?.stop) D.stop = true; }); if (!v) return; got.push({ v, text: D.values().map(q => q?.text ?? '–'), err: D.sides.map(q => D.settled(q).err), win: D.winner(), heat: await heatCheck(D) }); } finally { await D.close(); E.running = null; } }
  const [a, b] = got, base = M.what.includes('temp') ? scene.place.air : 0, size = (q) => Math.max(...q.map(x => Math.abs(x - base)), 1e-9), gap = Math.max(...a.v.map((x, i) => Math.abs(x - b.v[i]))) / size(b.v), same = a.win === b.win, none = got.some(q => q.text.includes('–')); const verdict = none ? 'There was nothing to check: this is too thin or too small to get a number from. Make it bigger, or measure something else.' : gap < 0.12 && same ? 'Both times came out the same, so you can trust the result.' : same ? `The two are ${Math.round(100 * gap)}% apart, but the same one wins. Say who wins, and round the numbers.` : 'Each time another one won. Call it a tie.';
  const close = dialog('The numbers, worked out twice', h('p', {}, h('b', {}, verdict)), h('table', { class: 'acc' }, h('tr', {}, h('th', {}, ''), h('th', {}, 'Rough'), h('th', {}, 'Fine')), scene.sides.map((s, i) => h('tr', {}, h('td', {}, scene.sides.length > 1 ? versionName(scene, i) : 'Result'), h('td', {}, a.text[i]), h('td', {}, b.text[i])))), b.heat ? h('p', { class: 'hint' }, b.heat) : null, h('div', { class: 'btns' }, button('OK', () => close(), { look: 'go' }))); status(verdict, !none && gap < 0.12 && same ? 'ok' : '');
});
// closed rooms: does the heat put in match the heat found in the air?
async function heatCheck(D) { const out = []; for (const s of D.sides) { const p = s.b.side.place; if (p.type !== 'room' || p.openings.length || p.walls !== 'insulated') return ''; let watts = 0; for (const t of s.b.side.things) { const T = THINGS[t.what]; if (t.heat?.temp !== undefined || T?.start) return ''; if (t.heat?.watts) watts += t.heat.watts * (1 - t.heat.radiant); for (const e of T?.air ? T.air(t.opts, T) : []) { if (e.hold !== undefined || e.until !== undefined) return ''; if (e.watts) watts += e.watts; } } if (Math.abs(watts) < 50) return ''; const r = (await D.report())[out.length], put = watts * r.seconds; out.push(100 * (r.heatInAir / put - 1)); } return out.length ? `Energy check: the heat found in the air matches the heat put in within ${Math.max(...out.map(Math.abs)).toFixed(1)}%.` : ''; }
function queueClip() { S.queue.push({ scene: clone(S.scene), detail: S.scene.detail, format: S.settings.format, fps: +S.settings.fps, state: 'waiting' }); renderPanels(); toast('Added to the list'); }
async function runQueue() { const done = []; await task(async () => { while (S.queue.length && !S.job.stop) { const q = S.queue[0]; q.state = 'making'; renderPanels(); const r = await makeAndSave(q.scene, { ...q, title: `${S.queue.length} to go. ${q.scene.name || q.scene.title}`, onProgress: (f) => { q.f = f; } }); if (!r) { q.state = 'waiting'; break; } done.push(r.id); S.queue.shift(); renderPanels(); } if (!S.queue.length) status(done.length === 1 ? 'Your video is ready.' : `All ${done.length} videos are ready.`, 'ok'); }); renderPanels(); }

// ---------- opening clips ----------
// a clip that is new starts in the saved style, if there is one
const inMyStyle = (raw) => (S.settings.style && S.settings.mine !== 0 ? applyStyle(raw, S.settings.style, { keep: true }) : raw);
function pickIdea(i) { const was = S.dirty || S.hist.length ? S.file : null; open(inMyStyle(clone(i.scene)), { name: i.scene.title, idea: i.id }).then(() => { if (was?.id) toast(`Your changes to "${was.name}" are in My clips.`, { action: ['Go back to it', () => openClip(was.id)] }); }); }
async function openClip(id) { try { const c = await api('GET', `/api/studio/clip/${id}`); await open(c.scene, { id, name: c.name }); } catch (e) { oops(e, 'opening the clip'); } }
function partTwo(scene, name) { const s = clone(scene), m = /^(.*?)(?:\s*\(part (\d+)\)|\s+part (\d+))$/i.exec(name || s.title), n = m ? +(m[2] || m[3]) + 1 : 2, base = m ? m[1] : name || s.title; s.name = `${base} part ${n}`; open(s, { name: s.name, say: `Part ${n}: change one thing, or answer a comment (Words > More options).` }).then(() => { autosave(); step('change'); }); }

// ---------- things: adding, swapping, moving ----------
let plan, hands; function drawPlan() { if (S.step === 'change') plan.show(E.trial || S.scene, S.models, S.side, S.sel); }
const PARTS = { window: { wall: 'left', y: 0.9, w: 0.9, h: 1.2, kind: 'window' }, door: { wall: 'right', y: 0, w: 0.85, h: 2.05, kind: 'door' }, hole: { wall: 'left', y: 1, w: 0.3, h: 0.3, kind: 'hole' } };
// what: the name of a thing, 'model:NAME' for an imported one, or '@speed', '@temp', '@smoke', '@window', '@door', '@hole'.
// Everything that adds comes through here, also a picture window that replaces add.js. When S.swap is set, it takes that thing's place.
async function addThing(what) {
  const swap = S.swap; S.swap = null; if (S.step !== 'change') step('change'); if (what[0] === '@') { addPart(what); return; } if (what.startsWith('model:')) await loadModelsFor({ a: what }); if (swap && allThings(S.scene).some(t => t.id === swap)) { swapThing(swap, what); return; }
  const at = freeSpot(S.scene, what, S.models, {}, 1, S.side), before = new Set(allThings(S.scene).map(t => t.id)); edit((s) => { const t = { what, ...extrasOf(what), ...at }; if (S.side >= 0) s.sides[S.side].add.push(t); else s.things.push(t); if (s.title === 'My clip' && s.things.length === 1) s.name = s.title; }); const id = allThings(S.scene).find(t => !before.has(t.id))?.id; if (id) { const t = allThings(S.scene).find(q => q.id === id), to = blows(t) && !toWall(t, t.at, S.scene.place, S.models) && targetPoint(id); if (to) { S.lastEdit = Date.now(); const a = aimAt(t, to); Object.assign(t, { turn: a.turn ?? t.turn, tip: a.tip ?? t.tip, opts: { ...t.opts, ...a.opts } }); } roomy(); carry(id, true); }
}
// Outdoors: something huge or tiny came in. The piece of yard grows with it, and the time fits how fast the wind gets past it.
function roomy() { const s = S.scene, yard = yardFor(s, S.models); if (yard) s.place.size = yard; const t = windTime(s, S.models); if (t) s.time.run = t; }
// where a new fan should blow: at the measuring point, else at someone, else at the middle of the room
function targetPoint(but) { const s = S.scene, D = E.preview?.sides[0]?.b; if (SPOT.includes(s.measure.what) && Array.isArray(s.measure.at)) return s.measure.at; const who = allThings(s).find(t => t.id !== but && t.id === s.measure.at) || allThings(s).find(t => t.what === 'person' && !t.hide); if (who) return [who.at[0], (who.y || 0) + (who.opts?.pose === 'lie' ? 0.75 : who.opts?.pose === 'sit' ? 1.15 : 1.4), who.at[1]]; return s.place.type === 'room' && D ? [s.place.size[0] / 2, 1.1, s.place.size[2] / 2] : null; }
// The same place, the same role in the comparison, another thing. The words follow.
function swapThing(id, what, all = false) {
  const s0 = S.scene, old = allThings(s0).find(t => t.id === id); if (!old || old.what === what) return; const next = { what, label: '' }, name = inSentence(next), twins = allThings(s0).filter(t => t.what === old.what && t.id !== id).map(t => t.id), ids = new Set(all ? [id, ...twins] : [id]), lifted = s0.sides.some(q => q.change[id]?.y !== undefined), changed = [];
  edit((s) => {
    for (const t of allThings(s)) if (ids.has(t.id)) { const floats = t.y !== null && !lifted; for (const k of ['opts', 'heat', 'label', 'color', 'finish', 'fill']) delete t[k]; Object.assign(t, { what, size: 1, tip: 0, roll: 0, smoke: 0, y: floats ? null : t.y }, extrasOf(what)); if (s.place.type === 'room') { const w = toWall({ ...t, opts: {} }, t.at, s.place, S.models), up = mountOf(what)?.at === 'ceiling' && freeSpot(s, what, S.models).y; if (w) Object.assign(t, w); if (up) t.y = up; } }
    for (const q of s.sides) for (const [k, c] of Object.entries(q.change)) if (ids.has(k)) { for (const f of ['opts', 'heat', 'color', 'finish', 'size', 'smoke']) delete c[f]; if (!Object.keys(c).length) delete q.change[k]; }
    for (const p of s.stickers || []) if (ids.has(p.on)) delete p.point;
    const say = (o, k) => { const w = swapWords(o[k], old, name); if (w !== o[k]) { o[k] = w; changed.push(w); } }; for (const k of ['title', 'question', 'note', 'result']) say(s, k); say(s.measure, 'say'); s.sides.forEach(q => say(q, 'label')); (s.beats || []).forEach(b => say(b, 'text'));
  }); roomy(); S.sel = id; hands.sel = id; renderPanels(); toast(`Swapped the ${inSentence(old)} for ${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}.${changed.length ? ' The words changed too.' : ''}`, { action: !all && twins.length ? [`Swap the other ${twins.length === 1 ? 'one' : twins.length} too`, () => { for (const t of twins) if (allThings(S.scene).find(q => q.id === t)?.what !== what) { undo(); swapThing(id, what, true); break; } }] : ['Undo', undo] });
}
const startSwap = (id) => { S.swap = id; addSomething(app); };
// a measuring point, a window, a door, a hole, or something on top of the picture
function addPart(what) {
  const k = what.slice(1), p = S.scene.place; if (STICKERS[k]) { if (S.scene.stickers?.length >= 24) { toast('That is as many as fit on one video: 24.'); return; } const t = starOf(S.scene) || allThings(S.scene).find(q => !q.hide); edit((s) => { (s.stickers ||= []).push({ kind: k, on: t ? t.id : p.type === 'room' ? p.size.map(v => v / 2) : [0, 1, 0], ...(k === 'emoji' ? { text: '😱' } : {}) }); }); carry('@pin:' + (S.scene.stickers.length - 1), true); return; } if (PARTS[k]) { if (p.type !== 'room') { status('Windows and doors need a room.', 'bad', ['Change the place', () => step('change', 'place')]); return; } const own = S.side >= 0 && S.scene.sides[S.side].change.place?.openings; edit((s) => { const o = { ...PARTS[k] }; o.h = Math.min(o.h, s.place.size[1] - o.y - 0.1); (own ? s.sides[S.side].change.place.openings : s.place.openings).push({ ...o, at: s.place.size[2] / 2 }); }); carry('@open:' + ((own ? S.scene.sides[S.side].change.place.openings : S.scene.place.openings).length - 1), true); return; }
  edit((s) => { const m = s.measure; if (!SPOT.includes(m.what)) m.best = 'none'; Object.assign(m, { what: k, say: '', at: p.type === 'room' ? [p.size[0] / 2, Math.min(1.2, p.size[1] / 2), p.size[2] / 2] : [0, 1.2, 0] }); }); carry('@point', true);
}
// It follows the mouse until the next click, in the picture or on the floor plan. A click anywhere else leaves it where it is.
function carry(sel, fresh = false) { showPlayer(null); S.sel = sel; E.fresh = fresh; renderPanels(); hands.sel = sel; if (E.preview?.sides.length && !E.busy) { if (pinOf(sel) >= 0) E.preview.relook(S.scene); else E.preview.restage(S.scene); if (sel === '@point') E.preview.remark(S.scene); } hands.carry(sel); if (pinOf(sel) < 0) plan.carry(sel); hint(`Move into the picture and click where it goes.${fresh ? ' Esc: never mind.' : ''}`, true); }
function letGo() { if (!hands?.drag && !plan?.drag) return; hands.letGo(); plan.letGo(); E.trial = null; hint(''); }
// Put a change made with the mouse into a clip. panel: the picture it was made in (-1: the floor plan of all versions).
function setPart(s, sel, patch, panel) {
  if (sel === '@sheet') { s.show.slice.at = patch.sheet; return; } if (pinOf(sel) >= 0) { const q = s.stickers?.[pinOf(sel)]; if (q) { Object.assign(q, patch); for (const f of ['point', 'size']) if (q[f] === null) delete q[f]; } return; } if (sel === '@point') { if (patch.at) { if (!Array.isArray(s.measure.at)) s.measure.say = ''; s.measure.at = patch.at; } return; }
  const j = openingOf(sel); if (j >= 0) { const o = (s.sides[panel]?.change.place?.openings || s.place.openings)[j]; if (o) Object.assign(o, patch); return; }
  // a side keeps its own version of a thing it already moved itself; everything else goes to all sides, unless one side is picked
  const own = s.sides[panel]?.change[sel], k = S.side >= 0 ? (panel >= 0 ? panel : S.side) : s.sides[panel]?.add.some(t => t.id === sel) || (own && Object.keys(patch).some(q => own[q] !== undefined)) ? panel : -1, list = k >= 0 ? sideOf(s, k).things : s.things, t = list.find(q => q.id === sel); if (!t) return;
  const put = (id, p) => { const base = s.things.find(q => q.id === id), q = k >= 0 && base ? s.sides[k].change[id] ||= {} : base || s.sides[k]?.add.find(r => r.id === id) || {}, { opts, ...rest } = p; Object.assign(q, rest); if (opts) q.opts = { ...q.opts, ...opts }; }, was = [...t.at], at = patch.at || was, turn = patch.turn !== undefined ? patch.turn - t.turn : 0, a = turn * Math.PI / 180; put(sel, patch);
  const ride = (id) => { for (const r of list) if (r.on === id) { const x = r.at[0] - was[0], z = r.at[1] - was[1]; put(r.id, { at: [+(at[0] + Math.cos(a) * x + Math.sin(a) * z).toFixed(3), +(at[1] - Math.sin(a) * x + Math.cos(a) * z).toFixed(3)], turn: ((r.turn + turn) % 360 + 360) % 360 }); ride(r.id); } }; if (patch.at || turn) ride(sel); // whoever sits on it comes along
}
// What comes along with a move: a thing with a back turns to the wall, a new fan keeps blowing at whoever it is for.
function helped(sel, patch, panel, free) {
  if (free || sel[0] === '@' || (patch.at ? patch.turn !== undefined : patch.turn === undefined)) return patch; const k = Math.max(0, panel), t = sideOf(S.scene, Math.min(k, S.scene.sides.length - 1)).things.find(q => q.id === sel) || allThings(S.scene).find(q => q.id === sel); if (!t) return patch;
  if (!patch.at) { const at = keepIn({ ...t, turn: patch.turn }, t.at, S.scene.place, S.models); return at.some((v, a) => Math.abs(v - t.at[a]) > 0.004) ? { ...patch, at } : patch; } // turned with its back against the wall: a step away from it
  const w = toWall(t, patch.at, S.scene.place, S.models); if (w) return { ...patch, ...w }; patch = { ...patch, at: keepIn(t, patch.at, S.scene.place, S.models) }; if (E.fresh && hands.drag?.sticky && blows(t)) { const to = targetPoint(sel); if (to) return { ...patch, ...aimAt({ ...t, at: patch.at }, to) }; } return patch;
}
// while the mouse moves something: show it, keep it to ourselves until it lets go
function changing(sel, patch, panel, done, free = false) {
  patch = helped(sel, patch, panel, free); if (done) { const any = Object.keys(patch).length; hands.letGo(); plan.letGo(); E.trial = null; hint(''); if (any) { saw('drag'); edit((s) => setPart(s, sel, patch, panel)); } else { renderPanels(); redraw((D) => (pinOf(sel) >= 0 ? D.relook(S.scene) : D.restage(S.scene))); } return; }
  const s = E.trial = clone(S.scene); setPart(s, sel, patch, panel); drawPlan(); redraw((D) => (sel === '@point' ? D.remark(s) : sel === '@sheet' || pinOf(sel) >= 0 ? D.relook(s) : D.restage(s))); if (hands.drag?.sticky) return; const at = patch.at || null, L = (v) => lenText(v, S.scene.units);
  hint(pinOf(sel) >= 0 ? pinHint(patch) : patch.turn !== undefined && !at ? 'Turning' : patch.y !== undefined && !patch.wall && !at ? `${L(patch.y)} off the floor` : sel === '@point' ? `${L(at[1])} off the floor` : patch.sheet !== undefined ? `${L(patch.sheet)} in` : patch.w ? `${L(patch.w)} wide, ${L(patch.h)} high` : Array.isArray(at) && S.scene.place.type === 'room' ? `${L(at[0])} from the left wall, ${L(at[1])} from the back wall` : '');
}
const pinHint = (p) => { if (p.on === undefined) return p.angle !== undefined ? 'Pull it longer, or turn it' : 'Bigger or smaller'; if (Array.isArray(p.on)) return 'Here in the air'; const t = allThings(S.scene).find(q => q.id === p.on); return t ? `${p.point ? 'On' : 'Around'} the ${inSentence(t)}` : ''; };
function dropIt(sel, fresh) { E.trial = null; plan.letGo(); hint(''); if (fresh) undo(); else { renderPanels(); redraw((D) => (sel === '@point' ? D.remark(S.scene) : pinOf(sel) >= 0 ? D.relook(S.scene) : D.restage(S.scene))); } }
const hint = (t, strong = false) => { const e = $('#hint'); e.textContent = t || (S.job || !$('#player').hidden ? '' : S.step === 'change' && !known('drag') ? 'Drag anything in the picture to move it. Drag the background to look around.' : ''); e.classList.toggle('carry', strong); };
function selectPart(sel, panel = -1) { if (S.side >= 0 && panel >= 0 && panel !== S.side) S.side = panel; if (sel && S.step !== 'change') step('change'); if (S.sel !== sel || panel >= 0) { S.sel = sel; hands.sel = sel; renderPanels(); } hint(''); }
// arrow keys: a little to the side, or to the back and front
function nudge([dx, dz], by) {
  const s = S.scene, at = (v, d) => +(v + d * by).toFixed(3), j = openingOf(S.sel), panel = S.side >= 0 ? S.side : 0; let patch = null; if (pinOf(S.sel) >= 0) patch = hands.push(s.stickers[pinOf(S.sel)], pinOf(S.sel), dx * 60 * by, dz * 60 * by); else if (S.sel === '@point') { const m = E.preview?.sides[0]?.b; if (m?.mark) { const q = m.mark.map((v, a) => +(v - m.off[a]).toFixed(3)); patch = { at: [at(q[0], dx), q[1], at(q[2], dz)] }; } } else if (j >= 0) { const o = (s.sides[panel]?.change.place?.openings || s.place.openings)[j]; patch = { at: Math.max(0, at(o.at, o.wall === 'left' || o.wall === 'right' ? dz : dx)) }; } else { const t = current().find(q => q.id === S.sel); if (t) patch = { at: keepIn(t, [at(t.at[0], dx), at(t.at[1], dz)], s.place, S.models) }; } if (patch) edit((q) => setPart(q, S.sel, patch, S.side));
}
// A changed look or set on the way to its final form (camera, a thing being dragged): shown at once.
let painting = false, paintAgain = false; async function redraw(how) { const D = E.preview; if (!D?.sides.length || E.busy) return; how(D); if (E.loop && $('#player').hidden) return; if (painting) { paintAgain = true; return; } painting = true; try { await D.paint(Math.max(0, D.k), view()); hands.draw(); } catch (e) { log(e.message); } finally { painting = false; if (paintAgain) { paintAgain = false; redraw(() => {}); } } }

// A few seconds of something that is otherwise only in the video: the move of the camera, or a card.
async function play(seconds, frame) {
  const D = E.preview; if (!D?.sides.length || S.job || E.show) return; showPlayer(null); E.show = true; const t0 = performance.now(); hands.off = true; hands.draw(); try { for (let t = 0; t < seconds && E.show && !S.job && D.sides.length; t = (performance.now() - t0) / 1000) { if (E.busy) { await rest(20); continue; } await frame(D, t); await tick(); } } catch (e) { log(e.message); } finally { E.show = false; D.peek = undefined; D.steady = true; D.shown = null; hands.off = !!S.job; if (!E.loop) redraw(() => {}); hands.draw(); }
}
const showMove = () => play(4, async (D, t) => { D.steady = false; D.peek = Math.min(1, t / 3.6); if (!E.loop) await D.paint(Math.max(0, D.k), view()); });
const showCard = (which) => { const c = S.scene[which]; if (c) play(c.for, async (D, t) => { D.shown = D.card(which, t); if (!E.loop) await D.paint(Math.max(0, D.k), view(), undefined, D.shown); }); };

// ---------- steps and panels ----------
const STEPS = [['pick', 'Pick an idea'], ['change', 'Make it yours'], ['make', 'Make the video']];
// Go to a step; page opens a page of the Change panel (null: its list).
function step(n, page) { if (n !== S.step || page !== undefined) S.page = page ?? null; const moved = n !== S.step; S.step = n; document.body.dataset.step = n; for (const b of $('#steps').children) { const on = b.dataset.step === n; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'step' : 'false'); } for (const [k] of STEPS) $('#tab-' + k).hidden = k !== n; for (const [id, k] of [['about', 'pick'], ['things', 'change'], ['videos', 'make']]) $('#rtab-' + id).hidden = k !== n; if (n !== 'change' && S.sel) { S.sel = null; if (hands) hands.sel = null; } renderPanels(); if (moved || page !== undefined) { $('#left').scrollTop = 0; $('#right').scrollTop = 0; } hint(''); runBar(); if (hands?.D) hands.draw(); }
// Draw the panels of this step again. Whoever is using the keyboard keeps their place.
function renderPanels() {
  if (!S.scene) return; const L = $('#left'), R = $('#right'), at = [L.scrollTop, R.scrollTop], f = document.activeElement, box = f && (L.contains(f) ? L : R.contains(f) ? R : null), all = () => [...box.querySelectorAll('button, input, select, textarea, summary, li[tabindex]')], i = box ? all().indexOf(f) : -1;
  if (S.step === 'pick') renderPick(app); else if (S.step === 'change') { renderChange(app); renderThings(app); } else { renderMake(app); renderVideos(app); } L.scrollTop = at[0]; R.scrollTop = at[1]; if (i >= 0 && !f.isConnected) { const g = all()[i]; if (g && g.tagName === f.tagName) g.focus({ preventScroll: true }); } if (S.step === 'change') drawPlan(); if (hands?.D) { hands.sel = S.sel; hands.draw(); }
}
const tools = () => { $('#btnUndo').disabled = !S.hist.length; $('#btnRedo').disabled = !S.redo.length; };
function renderAll() { tools(); renderPanels(); runBar(); $('#btnReset').hidden = !turnedAway(); }
async function refreshVideos() { const r = await api('GET', '/api/studio/state'); S.videos = r.videos; S.folder = r.folder; if (S.step === 'make') renderVideos(app); }
async function refreshClips() { const r = await api('GET', '/api/studio/state'); S.clips = r.clips; if (S.step === 'pick') renderPick(app); }
const setBlocks = (on) => { S.blocks = on; showPlayer(null); preview(0); renderPanels(); };
const turnedAway = () => { const c = S.scene?.show.camera; return !!c && (c.az !== null || c.el !== null || c.zoom !== 1); };

// ---------- wiring ----------
function wire() {
  rememberIn(S.settings.more.split(',').filter(Boolean), (l) => { S.settings.more = l.join(','); saveSettings(); });
  fill($('#steps'), STEPS.map(([k, t], i) => h('button', { type: 'button', 'data-step': k, onclick: () => step(k) }, h('i', {}, String(i + 1)), h('span', {}, t)))); const tool = (id, pic, t, title, fn) => { const b = $('#' + id); b.type = 'button'; b.title = title; b.onclick = fn; fill(b, icon(pic, 18), h('span', {}, t)); }; tool('btnUndo', 'undo', 'Undo', 'Take back the last change (Ctrl+Z)', undo); tool('btnRedo', 'redo', 'Redo', 'Do it again (Ctrl+Y)', redo); tool('btnHelp', 'help', 'Help', 'How do I...?', () => openHelp(app));
  buildRunBar(); const big = (on) => { E.big = !!on; const b = $('#btnBig'); b.classList.toggle('on', E.big); fill(b, icon('big', 18), h('span', {}, E.big ? 'Show the whole video' : 'Bigger picture')); };
  fill($('#look'), toggle('Moving air', S.settings.live ?? 1, (on) => { S.settings.live = on ? 1 : 0; saveSettings(); preview(0); }), popButton('Particles', 'dots', (close) => { const p = particleSliders(app); return [p.many, p.solid, p.size, isLive() ? null : h('p', { class: 'hint' }, 'Switch on "Moving air" next to this button to see them right here.'), button('Shape, color and more', () => { close(); step('change', 'air'); }, { pic: 'air', small: true, wide: true })]; }, { id: 'btnDots', title: 'How many particles show the air, and how solid they are', beside: () => $('#view') }), button('', () => {}, { id: 'btnBig', title: 'Only the rooms, as big as they fit: easier for placing things. The video keeps its shape.' }), button('Straighten the view', () => edit((s) => { Object.assign(s.show.camera, { az: null, el: null, zoom: 1 }); }), { id: 'btnReset', pic: 'camera', title: 'Back to the normal camera' })); $('#look .toggle').id = 'liveRow'; $('#look .toggle').title = 'Run the air right here while you change things. It rests when you use another window.'; $('#look input').id = 'chkLive'; big(S.settings.big); $('#btnBig').onclick = () => { big(!E.big); S.settings.big = E.big ? 1 : 0; saveSettings(); showPlayer(null); preview(0); }; $('#btnReset').hidden = true;
  const add = $('#btnAddThing'); fill(add, icon('plus', 20), h('span', {}, 'Add something')); add.onclick = () => { S.swap = null; app.addSomething(); }; $('#modelFile').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) addModel(f); };
  addEventListener('keydown', (e) => {
    const typed = typing(), mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(); if (mod && !typed && (key === 'z' || key === 'y')) { e.preventDefault(); if (S.job) return; key === 'y' || e.shiftKey ? redo() : undo(); return; } if (mod && key === 's') { e.preventDefault(); keepClip(); toast('Saved. The app also does this by itself.'); return; } if (typed || S.job || mod) return;
    if (e.key === 'Escape') { if (hands.drag || plan.drag) { const d = hands.drag || plan.drag; hands.letGo(); plan.letGo(); dropIt(d.sel, d.sticky && E.fresh); } else if (S.sel) { S.sel = null; renderPanels(); } else if (S.step === 'change' && S.page) step('change', null); }
    if (e.key === 'Delete' && S.sel && S.step === 'change') $('#inspector .del')?.click(); const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (dir && S.sel && document.activeElement?.type !== 'range') { e.preventDefault(); nudge(dir, e.shiftKey ? 0.25 : 0.05); }
  }); addEventListener('resize', () => preview(300)); addEventListener('pointerdown', (e) => { if (hands.drag?.sticky && e.target !== $('#view') && e.target !== $('#plan')) letGo(); }, true);
  plan = new Plan($('#plan'), { select: (sel) => selectPart(sel), change: (sel, patch, done, free) => changing(sel, patch, S.side, done, free), cancel: (sel) => dropIt(sel, false) });
  const aim = (f) => { f(S.scene.show.camera); redraw((D) => D.relook(clone(S.scene))); }; let from = null, zooming = 0; const camera = () => { S.dirty || (S.dirty = true); autosave(); $('#btnReset').hidden = !turnedAway(); if (S.page === 'camera') renderPanels(); };
  hands = new Hands($('#view'), $('#handles'), { select: selectPart, change: changing, cancel: dropIt, area: (page) => { step('change', page); if (page === 'words') { const f = $('#fTitle'); f?.focus(); f?.select(); } }, zoom: (f) => { aim((c) => { c.zoom = +Math.max(0.3, Math.min(10, c.zoom * f)).toFixed(3); }); clearTimeout(zooming); zooming = setTimeout(camera, 400); }, orbit: (dx, dy, done) => { if (done) { if (from) camera(); from = null; return; } if (S.scene.show.look === 'flat') return; const c = E.preview?.cam || { az: -20, el: 17 }; from ||= { az: c.az, el: c.el }; aim((q) => { q.az = Math.round(((from.az - dx * 0.35 + 540) % 360) - 180); q.el = Math.round(Math.max(-5, Math.min(89, from.el + dy * 0.3))); }); } });
  new ResizeObserver(() => hands.draw()).observe($('.screen'));
}

// ---------- jobs from Claude ----------
async function poll() {
  try {
    const r = await api('GET', '/api/poll?page=studio'); if (r.job && !S.job) { const j = r.job; let last = 0; const tell = (f, message) => { const now = Date.now(); if (now - last > 700) { last = now; api('POST', `/api/jobs/${j.id}/progress`, { progress: f, message }).catch(() => {}); } }; try { await loadModelsFor(j.scene); const { scene, notes } = checkScene(inMyStyle(j.scene), S.models); if (!j.scene.units && S.settings.units) scene.units = S.settings.units; await open(clone(scene), { name: scene.name || scene.title, say: 'Claude is making this clip.' }); step('make'); let out = null, err = null; await task(async () => { try { out = await makeAndSave(scene, { detail: j.detail || scene.detail, format: j.format || S.settings.format, fps: +S.settings.fps, title: 'Claude is making this clip', onProgress: (f, note) => tell(f, note || 'Simulating') }); } catch (e) { err = e; throw e; } }); if (!out) throw err || new Error('Stopped'); await api('POST', `/api/jobs/${j.id}/done`, { clip: { video: out.id, title: scene.title, values: out.values, raw: out.raw, sides: scene.sides.map(s => s.label), result: out.result, notes, report: out.report, seconds: out.seconds } }); status(`Claude's video is ready. ${out.result || ''}`, 'ok'); } catch (e) { await api('POST', `/api/jobs/${j.id}/done`, { error: e.message }); } } else if (r.job) await api('POST', `/api/jobs/${r.job.id}/done`, { error: 'The app is busy making another video.' });
  } catch { /* the app is closing or restarting */ } setTimeout(poll, 1000);
}

async function start() {
  const st = await api('GET', '/api/studio/state'); Object.assign(S.settings, st.settings || {}); S.settings.page = 'studio'; S.clips = st.clips; S.videos = st.videos; S.folder = st.folder; S.modelInfo = st.models || {}; wire(); saveSettings(); poll(); startUpdates({ settings: S.settings, busy: () => !!S.job }); await loadLogo(st.logo); const last = S.settings.last || '', mine = S.clips.find(c => c.id === last), idea = IDEAS.find(i => 'idea:' + i.id === last) || IDEAS.find(i => i.id === 'cow-ac') || IDEAS[0]; step('pick');
  await Promise.all(['500', '700', '800'].map(w => document.fonts.load(`${w} 40px Rubik`))).catch(() => {});
  try { E.gpu = await openGPU(); E.renderer = new Renderer(E.gpu); } catch (e) { $('#fatal').classList.add('on'); fill($('#fatal div'), h('h2', {}, "Clip Studio can't use your graphics card"), h('p', {}, 'It needs the graphics card to work out the air. Usually an update fixes this: first Microsoft Edge (menu > Help > About Microsoft Edge), then the driver of the card (AMD Software: Adrenalin Edition). Then open AirflowLab again.'), h('p', { class: 'hint' }, e.message)); log(e.message); return; }
  E.gpu.device.lost.then((i) => { if (i.reason !== 'destroyed') { $('#fatal').classList.add('on'); fill($('#fatal div'), h('h2', {}, 'The graphics card took a break'), h('p', {}, 'That often happens when its driver updates or a game takes over. Your clips and videos are safe.'), button('Start again', () => location.reload(), { look: 'go' })); log('device lost: ' + i.message); } }); if (S.settings.rate) E.gpu.pace.rate = S.settings.rate / 1000; else if (!E.gpu.software) { status('One moment: checking how fast your PC is...'); await speedTest(); status(''); } $('#chkLive').checked = isLive();
  const opened = mine ? await api('GET', `/api/studio/clip/${mine.id}`).catch(() => null) : null; if (opened) { await open(opened.scene, { id: mine.id, name: opened.name }); step('change'); } else await open(inMyStyle(clone(idea.scene)), { name: idea.scene.title, idea: idea.id }); if (E.gpu.software) status('This PC shows no graphics card to the app, so everything here takes very long.', 'bad'); if (!known('studio')) welcome(app);
  // the library of ready-made things comes down in the background, once, so it's there when Add something opens
  setTimeout(() => libraryState().then((q) => (q.state === 'ready' ? loadLibrary() : q.state === 'missing' ? getLibrary() : null)).catch(() => {}), 15000);
}
// half a second of work to know how long clips will take and how fine the live picture can be
async function speedTest() { try { const { KIND, MAT, cellWord } = await import('./flow.js'); const n = 96, cells = new Uint32Array(n ** 3); for (let k = 0, c = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++, c++) if (!i || !j || !k || i === n - 1 || j === n - 1 || k === n - 1) cells[c] = cellWord(KIND.SOLID, 0); const f = new Flow(E.gpu, { nx: n, ny: n, nz: n, dx: 0.03, cells, mats: new Float32Array(MAT), T0: 20 }, { uChar: 1 }); const t = performance.now(); while (performance.now() - t < 500) { const m = E.gpu.pace.steps(f.n); f.step(m); await E.gpu.pace.sent(m * f.n); } await f.done(); S.settings.rate = Math.round(1000 * E.gpu.pace.rate); saveSettings(); f.destroy(); } catch (e) { log(e.message); } }
// particles: the slider has room for both a handful and tens of thousands
const particlesNow = () => (S.scene ? S.scene.show.particles ?? autoParticles(S.scene) : 5000);
const app = { S, E, api, log, status, oops, open, edit, editThing, current, undo, redo, draft, make, run, makeAndSave, doubleCheck, queueClip, runQueue, addThing, addPart, addModel, swapThing, startSwap, selectPart, carry, step, pickIdea, openClip, partTwo, keepClip, refreshVideos, refreshClips, renderPanels, renderAll, preview, redraw, showPlayer, saveSettings, known, saw, setBlocks, setLogo, showMove, showCard, inMyStyle, tryLost, isLive, takes, particlesNow, mmss, loadModelsFor, MAX_PARTICLES, TOKEN, addSomething: () => addSomething(app), tour: () => tourStudio(app), rtab: (n) => step(n === 'videos' ? 'make' : 'change'), tab: (n) => step({ ideas: 'pick', build: 'change' }[n] || 'pick'), get hands() { return hands; }, get plan() { return plan; } };
window.studio = app; // for the picture window that adds things, and for tests
start().catch((e) => oops(e, 'starting'));
