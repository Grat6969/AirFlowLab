// My room: your room in 3D, the air in it worked out on the graphics card, and how it feels on
// your skin. This file runs the simulation and keeps the room and its history; the panels are in
// js/room/ (left: panels.js, right: things.js, setup.js, spot.js, guide.js).

import { normalizeScenario, buildGrid, cellSizeFor, fanSpeed } from './scenario.js';
import { initGPU, Solver, maxCellsFor } from './solver.js';
import { View, MAX_DOTS, DOTS, SOLID } from './render.js';
import { Plan } from './plan.js';
import { bodyParams, heatBalance, partAirFrom, averageBalances } from './comfort.js';
import { $, h, fill, button, toggle, seg, slider, icon, toast, typing, dialogOpen, more, rememberIn, popButton } from './ui.js';
import { tempText, speedText, lenText } from './units.js';
import { startUpdates, restarted } from './updates.js';
import { renderLeft, fillAnswer, READY_AT } from './room/panels.js';
import { renderRight, placeNew } from './room/things.js';
import { welcome, openHelp } from './room/guide.js';
import { setupBedroom } from './room/setup.js';
import { spotBusy, stopSpots } from './room/spot.js';
import { RoomMouse, keepIn } from './room/mouse.js';

const TOKEN = document.querySelector('meta[name=app-token]').content;
const clone = (v) => JSON.parse(JSON.stringify(v));

async function api(path, opts = {}) {
  const r = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'X-Token': TOKEN, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (restarted(r.status, j.error)) return new Promise(() => {});  // AirflowLab restarted: this window reloads by itself
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const api2 = (method, path, body) => api(path, { method, body });  // the shape help.js uses
function report(err) { console.error(err); api('/api/log', { body: { message: String(err?.stack || err) } }).catch(() => {}); }
window.addEventListener('error', (e) => report(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => report(e.reason));

const S = {
  cat: null, scen: null, gpu: null, solver: null, view: null, plan: null, grid: null,
  running: true, batch: 8, sel: null, rev: 0, saveTimer: null, measure: null, results: [], compareSel: new Set(),
  live: null, liveRoom: null, lastSample: 0, sampling: false, rate: 0, warnings: [],
  spotNow: {}, mouse: null, airKey: '',  // spotNow: what the air does at each measured spot, by its id; airKey: the room the air was worked out for
  settings: { seen: '', roomseen: '', more: '' }, units: 'us', step: 'room', page: null, hist: [], at: -1, presets: [], spot: null,
  layers: { y: 0.45, x: 0.5, z: 0.5, floor: true, side: false, front: false },
};

// ---------------------------------------------------------------- startup
async function start() {
  S.cat = await (await fetch('/static/catalog.json')).json();
  const [st, settings] = await Promise.all([api('/api/state'), api('/api/studio/settings').catch(() => ({}))]);
  Object.assign(S.settings, settings); S.units = S.settings.units === 'metric' ? 'metric' : 'us';
  rememberIn((S.settings.more || '').split(',').filter(Boolean), (list) => saveSettings({ more: list.join(',') }));
  saveSettings({ page: 'room' });
  S.scen = normalizeScenario(st.scenario, S.cat);
  S.rev = st.scenarioRev; S.results = st.results;
  remember();
  S.plan = new Plan($('#plan'), S.cat, { onSelect: (id, dragging) => select(id, dragging), onChange: () => changed('plan') });
  S.plan.units = S.units;
  buildChrome();
  S.step = ['room', 'feel', 'spot'].includes(S.settings.roomstep) ? S.settings.roomstep : 'room';
  S.plan.set(S.scen);
  step(S.step);
  startUpdates({ settings: S.settings, busy: () => !!S.measure });
  api('/api/presets').then((list) => { S.presets = list; if (S.step === 'room') renderLeft(app); }).catch(report);
  if (!known('welcome')) setTimeout(() => welcome(app), 300);
  try {
    S.gpu = await initGPU();
  } catch (e) {
    showFatal([h('h2', {}, "My room can't use your graphics card"), h('p', {}, 'It needs the graphics card to work out the air. Usually an update fixes this: first Microsoft Edge (menu > Help > About Microsoft Edge), then the graphics driver from the maker of your card.'), h('p', { class: 'hint' }, `What the PC said: ${e.message}`)]);
    return;
  }
  S.gpu.device.lost.then((info) => showFatal([h('h2', {}, 'The graphics card took a break'), h('p', {}, 'That often happens when its driver updates or a game takes over. Your room is saved.'), h('p', { class: 'hint' }, info.message || ''), button('Start again', () => location.reload(), { look: 'go' })]));
  S.view = new View(S.gpu, $('#view'));
  Object.assign(S.view.opts, { dots: S.settings.roomdots ?? DOTS, solid: S.settings.roomsolid ?? SOLID });
  S.mouse = new RoomMouse(app, S.view, $('#over'));  // before the camera, so that a drag on a thing is not a drag of the camera
  S.view.bindControls();
  rebuild();
  S.view.setView('corner');
  requestAnimationFrame(frame);
  setInterval(poll, 1000);
}

function showFatal(kids) { fill($('#fatal div'), kids); $('#fatal').classList.add('on'); }

// Recreate the grid and solver for the current room.
function rebuild() {
  if (!S.gpu) return;
  S.solver?.destroy();
  S.solver = null;
  const cat = S.cat, scen = S.scen;
  const maxCells = maxCellsFor(S.gpu);
  const dx = cellSizeFor(scen, cat, maxCells);
  try {
    S.grid = buildGrid(scen, cat, dx);
    S.solver = new Solver(S.gpu, S.grid, scen, cat, bodyParams(S.grid, cat));
  } catch (e) {
    report(e);
    showFatal([h('h2', {}, "The room couldn't be set up"), h('p', {}, 'The detail may be too fine for this graphics card. Try a coarser detail under The room > More options.'), h('p', { class: 'hint' }, e.message), button('Use Quick detail', () => { $('#fatal').classList.remove('on'); S.scen.sim.quality = 'fast'; changed('quality'); }, { look: 'go' })]);
    return;
  }
  $('#fatal').classList.remove('on');
  S.view.attach(S.solver, scen);
  S.airKey = airOf(scen); S.spotNow = {}; placeSpots();
  const temps = [scen.room.air_temp, scen.room.wall_temp, ...scen.objects.filter(o => o.temp != null).map(o => o.temp), ...scen.objects.filter(o => o.outdoor_temp != null).map(o => o.outdoor_temp)];
  S.view.opts.tMin = Math.floor(Math.min(...temps) - 0.5);
  S.view.opts.tMax = Math.ceil(Math.max(scen.room.air_temp + 4, Math.max(...temps) + 1));
  const fastest = Math.max(1, ...scen.objects.map(o => fanSpeed(o, cat) || 0));
  S.view.opts.speedMax = Math.round(Math.min(3, Math.max(0.6, fastest * 0.5)) * 10) / 10;
  applyLayers();
  renderLegend();
  S.warnings = S.grid.warnings;
  S.live = null; S.liveRoom = null; S.batch = 4; S.lastSample = 0;
  renderLive();
}

// The room as far as the air is concerned: without names and measured spots. When this stays the same the air simply goes on.
const airOf = (s) => JSON.stringify({ ...s, name: '', objects: s.objects.filter(o => o.type !== 'spot').map(({ name, ...o }) => o) });
const spotsOf = (s) => s.objects.filter(o => o.type === 'spot');
function placeSpots() { const list = spotsOf(S.scen); S.solver?.setSpots(list.map(o => ({ id: o.id, at: [o.x, o.y, o.z] }))); for (const id of Object.keys(S.spotNow)) if (!list.some(o => o.id === id)) delete S.spotNow[id]; }
function spotMoved(id = S.sel) { delete S.spotNow[id]; placeSpots(); }

// ---------------------------------------------------------------- main loop
let lastFrame = performance.now();
async function frame() {
  const now = performance.now();
  const wallDt = (now - lastFrame) / 1000; lastFrame = now;
  try {
    const sv = S.solver;
    if (sv && S.view) {
      let steps = 0;
      if (S.running || S.measure) {
        steps = S.batch;
        sv.step(steps);
      }
      S.view.draw(steps);
      S.mouse?.tick();
      const t0 = performance.now();
      await S.gpu.device.queue.onSubmittedWorkDone();
      const ms = Math.max(1, performance.now() - t0);
      if (steps) {
        const target = S.measure ? 70 : 28;
        S.batch = Math.max(1, Math.min(600, Math.round(S.batch * Math.min(2, Math.max(0.5, target / ms)))));
        S.rate = S.rate * 0.9 + 0.1 * (steps * sv.dt / Math.max(wallDt, 1e-3));
      }
      if ((S.running || S.measure) && performance.now() - S.lastSample > (S.measure ? 120 : 300) && !S.sampling) {
        S.lastSample = performance.now();
        S.sampling = true;
        takeSample(sv).finally(() => { S.sampling = false; });
      }
      renderStats();
    }
  } catch (e) { report(e); }
  requestAnimationFrame(frame);
}

async function takeSample(sv) {
  const got = await sv.sample();
  if (!got || sv !== S.solver) return;
  const { data, time, spots } = got;
  const g = sv.grid;
  const you = heatBalance(g.bodies[0], partAirFrom(data, sv.bodySlices[0], g, 0), S.scen.room, S.cat);
  // room: mean temperature and air speed, fastest air
  let ts = 0, vs = 0, vmax = 0, n = 0;
  for (let k = sv.roomSlice[0]; k < sv.roomSlice[1]; k++) { const v = data[4 * k], t = data[4 * k + 1]; if (!isFinite(v) || !isFinite(t)) continue; ts += t; vs += v; vmax = Math.max(vmax, v); n++; }
  const room = { mean_temp: ts / Math.max(n, 1), mean_speed: vs / Math.max(n, 1), max_speed: vmax };
  // live view: smooth over ~3 simulated seconds
  const a = S.live ? 1 - Math.exp(-Math.max(time - S.live.time, 0) / 3) : 1;
  const mix = (o, nv) => (o == null ? nv : o + a * (nv - o));
  if (!S.live) S.live = { time, hist: [] };
  S.live.time = time;
  S.live.hist.push(you); if (S.live.hist.length > 12) S.live.hist.shift();
  S.live.you = averageBalances(S.live.hist);
  S.liveRoom = { mean_temp: mix(S.liveRoom?.mean_temp, room.mean_temp), mean_speed: mix(S.liveRoom?.mean_speed, room.mean_speed), max_speed: mix(S.liveRoom?.max_speed, room.max_speed) };
  for (const { id, from, to } of spots) {  // the measured spots, over about a second and a half of air
    let v = 0, t = 0, k = 0; for (let i = from; i < to; i++) if (isFinite(data[4 * i]) && isFinite(data[4 * i + 1])) { v += data[4 * i]; t += data[4 * i + 1]; k++; } if (!k || !S.scen.objects.some(o => o.id === id)) continue;
    const old = S.spotNow[id], b = old ? 1 - Math.exp(-Math.max(time - old.time, 0) / 1.5) : 1, raw = { speed: v / k, temp: t / k }; S.spotNow[id] = { time, speed: old ? old.speed + b * (raw.speed - old.speed) : raw.speed, temp: old ? old.temp + b * (raw.temp - old.temp) : raw.temp };
    if (S.measure?.solver === sv && time >= S.measure.seconds - S.measure.average) (S.measure.spots[id] ||= []).push(raw);
  }
  if (spots.length) renderRight(app, { valuesOnly: true });
  const m = S.measure;
  if (m && m.solver === sv) {
    if (time >= m.seconds - m.average) {
      m.you.push(you); m.rooms.push(room);
      m.others.push(g.bodies.slice(1).map((b, i) => heatBalance(b, partAirFrom(data, sv.bodySlices[i + 1], g, i + 1), S.scen.room, S.cat)));
    }
    if (time >= m.seconds && m.you.length) finishMeasure();
  }
  renderLive();
}

// ---------------------------------------------------------------- measuring (a saved test, the best-spot search, or for Claude)
// onDone(result): used instead of saving (the best-spot search); onStop(why): told when it is cancelled.
function startMeasure({ seconds = 40, average, label, job = null, onDone = null, onStop = null }) {
  if (!S.solver) return false;
  S.solver.reset();
  S.live = null; S.liveRoom = null;
  S.measure = { solver: S.solver, seconds, average: Math.min(average ?? Math.min(15, seconds / 3), seconds), label, job, onDone, onStop, you: [], rooms: [], others: [], spots: {}, started: performance.now(), lastProgress: 0 };
  S.running = true;
  renderRunLine();
  return true;
}

function cancelMeasure(why) {
  const m = S.measure; if (!m) return;
  S.measure = null;
  if (m.job) api(`/api/jobs/${m.job.id}/done`, { body: { error: why || 'cancelled' } }).catch(report);
  m.onStop?.(why);
  renderRunLine(); renderLive();
}

async function finishMeasure() {
  const m = S.measure; S.measure = null;
  const sv = m.solver;
  const avgRoom = (k) => m.rooms.reduce((a, r) => a + r[k], 0) / m.rooms.length;
  const you = averageBalances(m.you);
  const others = (m.others[0] || []).map((_, i) => ({ name: sv.grid.bodies[i + 1].name, ...summ(averageBalances(m.others.map(o => o[i]))) }));
  const result = {
    label: m.label || S.scen.name, created: Date.now() / 1000, scenario: clone(S.scen),
    sim_seconds: sv.time, averaged_seconds: m.average, quality: S.scen.sim.quality, cell_size: sv.grid.dx, cells: sv.grid.n,
    grid: [sv.grid.nx, sv.grid.ny, sv.grid.nz], gpu: S.gpu.name, wall_seconds: (performance.now() - m.started) / 1000,
    you, others, spots: spotsOf(S.scen).filter(o => m.spots[o.id]?.length).map(o => ({ name: o.name, x: o.x, y: o.y, z: o.z, ...Object.fromEntries(['speed', 'temp'].map(k => [k, m.spots[o.id].reduce((a, r) => a + r[k], 0) / m.spots[o.id].length])) })), room: { mean_temp: avgRoom('mean_temp'), mean_speed: avgRoom('mean_speed'), max_speed: avgRoom('max_speed') },
    warnings: sv.grid.warnings, model: { effective_viscosity: sv.effNu, time_step: sv.dt },
  };
  renderRunLine();
  if (m.onDone) { m.onDone(result); return; }
  try {
    if (m.job) await api(`/api/jobs/${m.job.id}/done`, { body: { result } });
    else await api('/api/results', { body: result });
  } catch (e) { report(e); }
  await refreshSaved();
  toast(m.job ? `Claude's test is done: ${result.label}` : `Saved "${result.label}". It is under Saved tests.`);
}
function summ(b) { return b ? { wettedness: b.wettedness, verdict: b.verdict, heat_removed_w: b.heat_removed_w, metabolic_w: b.metabolic_w, air_speed_at_skin: b.air_speed_at_skin, air_temp_at_skin: b.air_temp_at_skin } : {}; }
async function refreshSaved() { try { S.results = await api('/api/results'); } catch (e) { report(e); } if (S.step === 'feel') renderLeft(app); }

// ---------------------------------------------------------------- talking to the app (jobs from Claude, room changes)
let polling = false;
async function poll() {
  if (polling) return; polling = true;
  try {
    const p = await api('/api/poll');
    if (p.job) await runJob(p.job);
    else if (p.scenarioRev && p.scenarioRev !== S.rev && !S.measure) {
      const st = await api('/api/state');
      S.rev = st.scenarioRev; S.scen = normalizeScenario(st.scenario, S.cat); remember();
      renderAll(); rebuild(); toast('Claude changed the room.', { action: ['Undo', undo] });
    }
    const m = S.measure;
    if (m?.job && performance.now() - m.lastProgress > 1000 && m.solver) {
      m.lastProgress = performance.now();
      const prog = Math.min(0.99, m.solver.time / m.seconds);
      api(`/api/jobs/${m.job.id}/progress`, { body: { progress: prog, message: `${Math.round(m.solver.time)} of ${m.seconds} s simulated` } }).catch(() => {});
    }
  } catch (e) { /* the app may be restarting */ }
  polling = false;
}

async function runJob(job) {
  if (spotBusy()) stopSpots(app, 'Claude asked for a test');
  if (S.measure) cancelMeasure('replaced by a new job');
  try {
    S.scen = normalizeScenario(job.scenario, S.cat);
    S.scen.sim.quality = job.quality || S.scen.sim.quality;
    remember();
    const r = await api('/api/scenario', { body: { scenario: S.scen } });
    S.rev = r.scenarioRev;
    renderAll(); rebuild();
    if (!S.solver) throw new Error('the simulation could not be set up');
    startMeasure({ seconds: job.seconds, average: job.average, label: job.label, job });
  } catch (e) {
    report(e);
    api(`/api/jobs/${job.id}/done`, { body: { error: String(e.message || e) } }).catch(() => {});
  }
}

// ---------------------------------------------------------------- the room: changes, history, saving
// Every change goes through here: checked, drawn, saved after a moment, and kept for Undo.
function changed(from, { keep = true } = {}) {
  S.scen = normalizeScenario(S.scen, S.cat); if (S.solver && S.airKey === airOf(S.scen)) {  // only a name or a measured spot: the air goes on
    if (keep) remember(); S.plan.set(S.scen); S.view?.putBack(); placeSpots(); renderPanels(); S.mouse?.draw(); save(); return;
  }
  if (S.measure && !S.measure.job && !S.spot?.running && from !== 'spot') { cancelMeasure('the room was edited'); toast('Stopped the test: the room changed. Start it again when the room is ready.'); }
  if (spotBusy() && from !== 'spot') stopSpots(app, 'the room was changed');
  if (keep) remember();
  S.plan.set(S.scen);
  renderPanels();
  rebuild();
  save();
}
function save() {
  clearTimeout(S.saveTimer); $('#saved').textContent = '';
  S.saveTimer = setTimeout(async () => {
    try { const r = await api('/api/scenario', { body: { scenario: S.scen } }); S.rev = r.scenarioRev; $('#saved').textContent = 'Saved'; } catch (e) { report(e); $('#saved').textContent = 'Not saved yet'; }
  }, 400);
}
function remember() {  // one step of Undo; the same room twice in a row counts once
  const now = JSON.stringify(S.scen);
  if (S.hist[S.at] === now) return;
  S.hist = S.hist.slice(0, S.at + 1); S.hist.push(now);
  if (S.hist.length > 80) S.hist.shift();
  S.at = S.hist.length - 1; renderUndo();
}
function goTo(at) {
  if (at < 0 || at >= S.hist.length) return;
  const scen = normalizeScenario(JSON.parse(S.hist[at]), S.cat), same = S.solver && S.airKey === airOf(scen);
  if (!same) { if (S.measure && !S.measure.job) cancelMeasure('undo'); if (spotBusy()) stopSpots(app, 'undo'); }
  S.at = at; S.scen = scen;
  if (S.sel && S.sel !== '__you' && !S.scen.objects.some(o => o.id === S.sel)) S.sel = null;
  S.plan.select(S.sel); S.plan.set(S.scen); renderPanels(); if (same) { placeSpots(); S.mouse?.draw(); } else rebuild(); save(); renderUndo();
}
const undo = () => goTo(S.at - 1), redo = () => goTo(S.at + 1);
function renderUndo() { const u = $('#btnUndo'), r = $('#btnRedo'); if (u) u.disabled = S.at <= 0; if (r) r.disabled = S.at >= S.hist.length - 1; }
// a whole new room (ready-made, the bedroom setup, a saved test): one step back is the old room
function setRoom(scen, why) {
  S.scen = normalizeScenario(clone(scen), S.cat); S.sel = null; S.plan.select(null);
  changed('room');
  if (why) toast(why, { action: ['Undo', undo] });
}

// a new name changes nothing in the air: no restart, and typing stays where it is
let nameTimer;
function renamed() { S.plan.draw(); save(); clearTimeout(nameTimer); nameTimer = setTimeout(remember, 700); }
function select(id, dragging = false) {
  S.sel = id;
  if (dragging) { renderRight(app, { valuesOnly: true }); return; }
  S.plan.select(id); renderRight(app);
}
function remove(id = S.sel) {
  const i = S.scen.objects.findIndex(x => x.id === id);
  if (i < 0) return;
  const name = S.scen.objects[i].name || S.cat.types[S.scen.objects[i].type].label;
  S.scen.objects.splice(i, 1); if (S.sel === id) S.sel = null; S.plan.select(S.sel);
  changed('remove'); toast(`Took out ${name}.`, { action: ['Undo', undo] });
}
function add(type, opts = {}) {
  const o = placeNew(app, type, opts);
  S.scen.objects.push(o); S.sel = o.id; S.plan.select(o.id);
  changed('add');
  if (type === 'spot') S.mouse?.carry(o.id, true);  // it hangs on the mouse until it is put somewhere
  return o;
}

// ---------------------------------------------------------------- settings and words seen once
function saveSettings(part) { Object.assign(S.settings, part); api('/api/studio/settings', { body: part }).catch(() => {}); }
const known = (k) => (S.settings.roomseen || '').split(',').includes(k);
const saw = (k) => { if (!known(k)) saveSettings({ roomseen: [...(S.settings.roomseen || '').split(',').filter(Boolean), k].join(',') }); };
function setUnits(u) {
  S.units = u; S.plan.units = u; S.plan.draw(); saveSettings({ units: u });
  renderLegend(); renderPanels(); renderRunLine();
}

// ---------------------------------------------------------------- the window around the room
const STEPS = [['room', 'Your room'], ['feel', 'How it feels'], ['spot', 'Best spot for a fan']];
function step(n, page = null) {
  if (n !== S.step) S.page = null;
  if (page) S.page = page;
  S.step = n; document.body.dataset.step = n;
  for (const b of $('#steps').children) { const on = b.dataset.step === n; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'step' : 'false'); }
  if (S.settings.roomstep !== n) saveSettings({ roomstep: n });
  renderPanels(); renderRunLine();
}
function renderPanels() { renderLeft(app); renderRight(app); renderUndo(); }
function renderAll() { S.plan.set(S.scen); renderPanels(); }

function buildChrome() {
  fill($('#steps'), STEPS.map(([k, t], i) => h('button', { type: 'button', 'data-step': k, onclick: () => step(k) }, h('i', {}, String(i + 1)), h('span', {}, t))));
  fill($('#unitsBox'), seg([['us', '°F', null, 'Feet, °F and mph'], ['metric', '°C', null, 'Meters, °C and km/h']], S.units, setUnits, { label: 'Units' }));
  const tool = (id, pic, t, title, fn) => { const b = $('#' + id); b.type = 'button'; b.title = title; b.onclick = fn; fill(b, icon(pic, 18), h('span', {}, t)); };
  tool('btnUndo', 'undo', 'Undo', 'Take back the last change (Ctrl+Z)', undo); tool('btnRedo', 'redo', 'Redo', 'Do it again (Ctrl+Y)', redo); tool('btnHelp', 'help', 'Help', 'How do I...?', () => openHelp(app));
  renderViewBar();
  document.addEventListener('keydown', (e) => {
    if (dialogOpen() || typing()) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return; }
    if (e.target.closest?.('button, input, select, textarea, a')) return;
    const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (way && S.sel) { e.preventDefault(); nudge(way, e.shiftKey ? 0.25 : 0.05); return; }
    if (e.code === 'Space') { e.preventDefault(); togglePause(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel && S.sel !== '__you') remove();
    if (e.key === 'Escape' && S.sel) { S.sel = null; S.plan.select(null); renderRight(app); }
  });
}

// arrow keys: what is picked, a little to the side or to the back and front
function nudge([x, z], by) {
  const R = S.scen.room, o = S.sel === '__you' ? S.scen.person : S.scen.objects.find(q => q.id === S.sel), at = (v, max) => Math.round(Math.min(max - 0.05, Math.max(0.05, v)) * 100) / 100; if (!o || S.measure) return;
  if (o.wall) o.along = at(o.along + (o.wall === 'left' || o.wall === 'right' ? z : x) * by, o.wall === 'left' || o.wall === 'right' ? R.depth : R.width); else { o.x = at(o.x + x * by, R.width); o.z = at(o.z + z * by, R.depth); keepIn(o, S.scen, S.sel === '__you'); }
  if (o.type === 'spot') spotMoved(); S.plan.draw(); S.mouse?.draw(); clearTimeout(nudge.timer); nudge.timer = setTimeout(() => changed('keys'), 450);  // the air starts again once the keys rest
}
const hint = (t) => { const e = $('#hint'); e.textContent = t; e.classList.toggle('carry', !!t && !!S.mouse?.drag?.sticky); };

// the bar over the 3D picture: what to show and from where
function renderViewBar() {
  const v = () => S.view, L = S.layers;
  const hgt = h('label', { class: 'mini-range', title: 'How high the colored layer is' }, h('span', {}, 'Floor'), h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: L.y, 'aria-label': 'Height of the colored layer', oninput: (e) => { L.y = +e.target.value; applyLayers(); } }), h('span', {}, 'Ceiling'));
  const layer = toggle('Colored layer', L.floor, (on) => { L.floor = on; applyLayers(); hgt.hidden = !on; });
  hgt.hidden = !L.floor;
  fill($('#viewBar'),
    seg([['speed', 'Wind', 'air', 'Color the air by how fast it moves'], ['temp', 'Warmth', 'heat', 'Color the air by how warm it is']], 'speed', (m) => { if (v()) { v().opts.mode = m; renderLegend(); } }, { label: 'What the colors show' }),
    popButton('Particles', 'dots', () => { const o = v()?.opts || { dots: DOTS, solid: SOLID }, neat = (n) => (n < 50 ? 0 : n < 1000 ? Math.round(n / 10) * 10 : Math.round(n / 100) * 100), keep = () => saveSettings({ roomdots: o.dots, roomsolid: o.solid }); return [
      slider({ label: 'How many', value: o.dots, min: 0, max: MAX_DOTS, curve: 2.5, kind: 'count', show: (n) => neat(n).toLocaleString('en-US'), ends: ['none', 'a storm of them'], set: (n, soft) => { o.dots = neat(n); if (!soft) keep(); } }),
      slider({ label: 'How solid', value: o.solid, min: 0, max: 1, step: 0.01, kind: 'percent', ends: ['see-through', 'solid'], set: (n, soft) => { o.solid = n; if (!soft) keep(); } }),
      h('p', { class: 'hint' }, 'The particles go along with the air. They only show it: more or fewer of them changes nothing about the air.')]; }, { id: 'btnDots', title: 'How many particles show the air, and how solid they are', beside: () => $('.view-box') }),
    layer, hgt,
    seg([['corner', 'Corner', null, 'Look from a corner'], ['top', 'Above', null, 'Look from above'], ['front', 'Front', null, 'Look from the front'], ['side', 'Side', null, 'Look from the side']], 'corner', (c) => v()?.setView(c), { label: 'Look from' }),
    button('', snap, { pic: 'camera', title: 'Save this picture' }),
    more('roomview', () => [
      toggle('Layer across the room, left to right', L.front, (on) => { L.front = on; applyLayers(); }),
      h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: L.z, 'aria-label': 'Where the left-to-right layer is', oninput: (e) => { L.z = +e.target.value; applyLayers(); } }),
      toggle('Layer from back to front', L.side, (on) => { L.side = on; applyLayers(); }),
      h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: L.x, 'aria-label': 'Where the back-to-front layer is', oninput: (e) => { L.x = +e.target.value; applyLayers(); } }),
      h('p', { class: 'hint' }, 'Drag the picture to turn it, use the mouse wheel to go closer, drag with the right button to slide it.'),
    ], 'More ways to look'));
}
function applyLayers() {
  const v = S.view; if (!v) return; const R = S.scen.room, L = S.layers;
  v.opts.slices.y = L.floor ? L.y * R.height : null;
  v.opts.slices.x = L.side ? L.x * R.width : null;
  v.opts.slices.z = L.front ? L.z * R.depth : null;
}
async function snap() {
  if (!S.view?.solver) return;
  const blob = await S.view.capture();
  const a = h('a', { href: URL.createObjectURL(blob), download: `AirflowLab ${S.scen.name} ${S.view.opts.mode === 'temp' ? 'warmth' : 'wind'}.png`.replace(/[^A-Za-z0-9 ._-]/g, '') }); a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Saved the picture to your Downloads folder.');
}
// the color key in the corner of the picture
function renderLegend() {
  const o = S.view?.opts; if (!o) return; const speed = o.mode !== 'temp', u = S.units;
  const grad = speed ? 'linear-gradient(90deg,#30123b,#4662d7,#36a9e1,#1be5b5,#74fe5d,#c9ef34,#fbb938,#f56918,#c92903,#7a0403)' : 'linear-gradient(90deg,#3b4cc0,#dddddd,#b40426)';
  fill($('#legend'), h('b', {}, speed ? 'How fast the air moves' : 'How warm the air is'), h('div', { class: 'bar', style: `background:${grad}` }),
    h('div', { class: 'ticks' }, h('span', {}, speed ? 'still' : tempText(o.tMin, u)), h('span', {}, speed ? speedText(o.speedMax, u) : tempText(o.tMax, u))));
}
function togglePause() { if (S.measure) return; S.running = !S.running; renderRunLine(); }
function startOver() { if (S.measure && !S.measure.job) cancelMeasure('started over'); S.solver?.reset(); S.live = null; S.liveRoom = null; renderLive(); }

// the line under the picture: pause, start over, how far the air is, and the one next step (yellow)
function renderRunLine() {
  const m = S.measure, box = $('#runLine'); if (!box) return;
  const next = nextStep();
  fill(box,
    m ? button(m.job ? "Stop Claude's test" : S.spot ? 'Stop trying spots' : 'Stop the test', () => (S.spot ? stopSpots(app, 'stopped') : cancelMeasure('cancelled in the app')), { pic: 'stop' })
      : button(S.running ? 'Pause' : 'Play', togglePause, { pic: S.running ? 'pause' : 'play', title: 'Pause or play the air (Space)' }),
    m ? null : button('Start over', startOver, { pic: 'redo', title: 'Start the air from still again' }),
    h('span', { class: 'run-text', id: 'runText' }),
    next ? button(next[0], next[1], { look: 'go', pic: 'next', id: 'btnNext' }) : null);
  renderStats(true);
}
function nextStep() {
  if (S.measure) return null;
  if (S.step === 'room') return known('setup') || S.scen.objects.length ? ['See how it feels', () => step('feel')] : ['Set up my bedroom', () => setupBedroom(app)];
  if (S.step === 'feel') return ['Find the best spot for a fan', () => step('spot')];
  return null;  // the best-spot page has its own yellow button
}
let statsAt = 0;
function renderStats(now = false) {
  const sv = S.solver, el = $('#runText'); if (!sv || !el) return;
  if (!now && performance.now() - statsAt < 250) return; statsAt = performance.now();
  const m = S.measure, t = sv.time;
  el.textContent = m ? `${m.job ? 'Claude asked for a test' : S.spot ? S.spot.say : 'Testing'}: ${Math.min(m.seconds, Math.floor(t))} of ${m.seconds} seconds of air${S.rate > 0.05 ? `, about ${Math.max(1, Math.round((m.seconds - t) / S.rate))} s to go` : ''}`
    : `${Math.floor(t)} seconds of air so far${S.running ? (S.rate > 0.01 ? (S.rate >= 0.95 ? `, ${S.rate.toFixed(1)}× as fast as real life` : `, ${Math.round(1 / Math.max(S.rate, 0.01))} s of waiting for each second of air`) : '') : ', paused'}`;
  if (S.step === 'feel' && S.live && t < READY_AT + 1) fillAnswer(app);
}
function renderLive() { if (S.step === 'feel') fillAnswer(app); if (S.spot) renderLeft(app, { live: true }); }

// ---------------------------------------------------------------- everything the panels may use
const app = {
  S, api, api2, report, clone, undo, redo, step, changed, renamed, setRoom, select, remove, add, known, saw, saveSettings, renderPanels, renderAll, renderRunLine, renderLegend, rebuild,
  startMeasure, cancelMeasure, refreshSaved, hint, spotMoved, units: () => S.units, len: (m) => lenText(m, S.units), temp: (c, d = 0) => tempText(c, S.units, d), speed: (v) => speedText(v, S.units),
  get view() { return S.view; }, get mouse() { return S.mouse; }, setUnits, startOver, togglePause,
};
window.room = app;
window.__airflow = S; // for tests

start().catch((e) => { report(e); showFatal([h('h2', {}, "My room couldn't start"), h('p', {}, e.message), button('Try again', () => location.reload(), { look: 'go' })]); });
