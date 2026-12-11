// AirflowLab app: wires the room editor, the GPU solver, the 3D view, the
// results panel and the job queue (simulations Claude asks for).

import { normalizeScenario, buildGrid, cellSizeFor, newId, fanSpeed, KIND } from './scenario.js';
import { initGPU, Solver, maxCellsFor } from './solver.js';
import { View } from './render.js';
import { Plan } from './plan.js';
import { bodyParams, heatBalance, partAirFrom, averageBalances } from './comfort.js';

const TOKEN = document.querySelector('meta[name=app-token]').content;
const VERSION = document.querySelector('meta[name=app-version]').content;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => (v == null || !isFinite(v) ? '–' : (+v).toFixed(d));

async function api(path, opts = {}) {
  const r = await fetch(path, {
    method: opts.method || (opts.body ? 'POST' : 'GET'),
    headers: { 'X-Token': TOKEN, ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (opts.raw) return r;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
function report(err) { console.error(err); api('/api/log', { body: { message: String(err?.stack || err) } }).catch(() => {}); }
window.addEventListener('error', (e) => report(e.error || e.message));
window.addEventListener('unhandledrejection', (e) => report(e.reason));

const S = {
  cat: null, scen: null, gpu: null, solver: null, view: null, plan: null, grid: null,
  running: true, batch: 8, sel: null, rev: 0, saveTimer: null, measure: null, results: [], compareSel: new Set(),
  live: null, liveRoom: null, lastSample: 0, sampling: false, rate: 0, frameMs: 0, warnings: [],
};

// ---------------------------------------------------------------- startup
async function start() {
  $('ver').textContent = VERSION;
  S.cat = await (await fetch('/static/catalog.json')).json();
  const st = await api('/api/state');
  S.scen = normalizeScenario(st.scenario, S.cat);
  S.rev = st.scenarioRev; S.results = st.results;
  S.plan = new Plan($('plan'), S.cat, { onSelect: selectThing, onChange: () => changed('plan') });
  buildStaticUI();
  renderAll();
  renderSaved();
  try {
    S.gpu = await initGPU();
  } catch (e) {
    showFatal(`<h2>Your graphics card isn't available to AirflowLab</h2><p>${esc(e.message)}</p><p>AirflowLab runs its simulation on the graphics card through WebGPU, which Microsoft Edge and Chrome support on Windows 10 and 11. Update Edge (Settings &gt; About) and your graphics driver (AMD Software: Adrenalin Edition), then reopen AirflowLab. In Edge, <b>edge://gpu</b> shows whether WebGPU is on.</p>`);
    return;
  }
  S.gpu.device.lost.then((info) => showFatal(`<h2>The graphics card stopped responding</h2><p>${esc(info.message)}</p><p>Try a lower detail setting, then reopen AirflowLab.</p>`));
  $('gpuInfo').textContent = 'Graphics: ' + S.gpu.name;
  S.view = new View(S.gpu, $('view'));
  S.view.bindControls();
  rebuild();
  requestAnimationFrame(frame);
  setInterval(poll, 1000);
}

function showFatal(html) { $('fatal').innerHTML = `<div>${html}</div>`; $('fatal').classList.add('on'); }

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
    showFatal(`<h2>Couldn't set up the simulation</h2><p>${esc(e.message)}</p><p>Try a lower detail setting.</p>`);
    return;
  }
  S.view.attach(S.solver, scen);
  const temps = [scen.room.air_temp, scen.room.wall_temp, ...scen.objects.filter(o => o.temp != null).map(o => o.temp), ...scen.objects.filter(o => o.outdoor_temp != null).map(o => o.outdoor_temp)];
  S.view.opts.tMin = Math.floor(Math.min(...temps) - 0.5);
  S.view.opts.tMax = Math.ceil(Math.max(scen.room.air_temp + 4, Math.max(...temps) + 1));
  const fastest = Math.max(1, ...scen.objects.map(o => fanSpeed(o, cat) || 0));
  S.view.opts.speedMax = Math.round(Math.min(3, Math.max(0.6, fastest * 0.5)) * 10) / 10;
  applySliceInputs();
  renderLegend();
  S.warnings = S.grid.warnings;
  renderWarnings();
  S.live = null; S.liveRoom = null; S.batch = 4; S.lastSample = 0;
  renderLive();
}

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
      const t0 = performance.now();
      await S.gpu.device.queue.onSubmittedWorkDone();
      const ms = Math.max(1, performance.now() - t0 + (now - t0 > 0 ? 0 : 0));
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
  const { data, time } = got;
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

// ---------------------------------------------------------------- measuring (manual or for Claude)
function startMeasure({ seconds = 40, average, label, job = null }) {
  if (!S.solver) return;
  S.solver.reset();
  S.live = null; S.liveRoom = null;
  S.measure = { solver: S.solver, seconds, average: Math.min(average ?? Math.min(15, seconds / 3), seconds), label, job, you: [], rooms: [], others: [], started: performance.now(), lastProgress: 0 };
  renderJobBanner();
}

function cancelMeasure(why) {
  const m = S.measure; if (!m) return;
  S.measure = null;
  if (m.job) api(`/api/jobs/${m.job.id}/done`, { body: { error: why || 'cancelled' } }).catch(report);
  renderJobBanner();
}

async function finishMeasure() {
  const m = S.measure; S.measure = null;
  const sv = m.solver;
  const avgRoom = (k) => m.rooms.reduce((a, r) => a + r[k], 0) / m.rooms.length;
  const you = averageBalances(m.you);
  const others = (m.others[0] || []).map((_, i) => ({ name: sv.grid.bodies[i + 1].name, ...summ(averageBalances(m.others.map(o => o[i]))) }));
  const result = {
    label: m.label || S.scen.name, created: Date.now() / 1000, scenario: S.scen,
    sim_seconds: sv.time, averaged_seconds: m.average, quality: S.scen.sim.quality, cell_size: sv.grid.dx, cells: sv.grid.n,
    grid: [sv.grid.nx, sv.grid.ny, sv.grid.nz], gpu: S.gpu.name, wall_seconds: (performance.now() - m.started) / 1000,
    you, others, room: { mean_temp: avgRoom('mean_temp'), mean_speed: avgRoom('mean_speed'), max_speed: avgRoom('max_speed') },
    warnings: sv.grid.warnings, model: { effective_viscosity: sv.effNu, time_step: sv.dt },
  };
  try {
    if (m.job) await api(`/api/jobs/${m.job.id}/done`, { body: { result } });
    else await api('/api/results', { body: result });
  } catch (e) { report(e); }
  renderJobBanner();
  await refreshSaved();
  flash(`Saved “${result.label}”: ${you.verdict}`);
}
function summ(b) { return b ? { wettedness: b.wettedness, verdict: b.verdict, heat_removed_w: b.heat_removed_w, metabolic_w: b.metabolic_w, air_speed_at_skin: b.air_speed_at_skin, air_temp_at_skin: b.air_temp_at_skin } : {}; }

// ---------------------------------------------------------------- talking to the app (jobs, room changes)
let polling = false;
async function poll() {
  if (polling) return; polling = true;
  try {
    const p = await api('/api/poll');
    if (p.job) await runJob(p.job);
    else if (p.scenarioRev && p.scenarioRev !== S.rev && !S.measure) {
      const st = await api('/api/state');
      S.rev = st.scenarioRev; S.scen = normalizeScenario(st.scenario, S.cat);
      renderAll(); rebuild(); flash('Room updated by Claude');
    }
    const m = S.measure;
    if (m?.job && performance.now() - m.lastProgress > 1000 && m.solver) {
      m.lastProgress = performance.now();
      const prog = Math.min(0.99, m.solver.time / m.seconds);
      api(`/api/jobs/${m.job.id}/progress`, { body: { progress: prog, message: `${fmt(m.solver.time, 0)} of ${m.seconds} s simulated` } }).catch(() => {});
    }
  } catch (e) { /* the app may be restarting */ }
  polling = false;
}

async function runJob(job) {
  if (S.measure) cancelMeasure('replaced by a new job');
  try {
    S.scen = normalizeScenario(job.scenario, S.cat);
    S.scen.sim.quality = job.quality || S.scen.sim.quality;
    const r = await api('/api/scenario', { body: { scenario: S.scen } });
    S.rev = r.scenarioRev;
    renderAll(); rebuild();
    if (!S.solver) throw new Error('the simulation could not be set up');
    S.running = true; renderRunBtn();
    startMeasure({ seconds: job.seconds, average: job.average, label: job.label, job });
  } catch (e) {
    report(e);
    api(`/api/jobs/${job.id}/done`, { body: { error: String(e.message || e) } }).catch(() => {});
  }
}

// ---------------------------------------------------------------- editing
function changed(from) {
  if (S.measure) cancelMeasure('the room was edited');
  S.scen = normalizeScenario(S.scen, S.cat);
  if (from !== 'plan') S.plan.set(S.scen); else S.plan.draw();
  renderThingList(); renderInspector();
  if (from === 'plan' || from === 'person') renderPersonForm();
  rebuild();
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(async () => {
    try { const r = await api('/api/scenario', { body: { scenario: S.scen } }); S.rev = r.scenarioRev; } catch (e) { report(e); }
  }, 400);
}

function selectThing(id, dragging = false) {
  S.sel = id;
  if (!dragging) { renderThingList(); renderInspector(); if (id && id !== '__you') openTab('things'); }
  else renderInspector(true);
}

// ---------------------------------------------------------------- UI: forms
function field(container, key, def, value, onSet, info = {}) {
  const lab = document.createElement('label'); lab.textContent = info.label || def.label || key;
  const ctl = document.createElement('div'); ctl.className = 'ctl';
  let el;
  const opts = info.options || def.options;
  if (opts) {
    el = document.createElement('select');
    for (const o of opts) { const op = document.createElement('option'); op.value = o; op.textContent = o.replace(/_/g, ' '); el.appendChild(op); }
    el.value = value; el.onchange = () => onSet(el.value);
  } else if (info.kind === 'bool') {
    el = document.createElement('input'); el.type = 'checkbox'; el.checked = !!value; el.onchange = () => onSet(el.checked);
  } else if (info.kind === 'text') {
    el = document.createElement('input'); el.type = 'text'; el.value = value ?? ''; el.style.width = '150px'; el.onchange = () => onSet(el.value);
  } else {
    el = document.createElement('input'); el.type = 'number';
    el.step = info.step ?? def.step ?? (def.unit === 'm' ? 0.05 : 0.5);
    if ((info.min ?? def.min) != null) el.min = info.min ?? def.min;
    if ((info.max ?? def.max) != null) el.max = info.max ?? def.max;
    el.value = value == null ? '' : Math.round(value * 1000) / 1000;
    if (info.optional) el.placeholder = 'auto';
    el.onchange = () => onSet(el.value === '' ? (info.optional ? null : value) : +el.value);
  }
  el.dataset.key = key;
  ctl.appendChild(el);
  const unit = info.unit || def.unit;
  if (unit) { const u = document.createElement('span'); u.className = 'unit'; u.textContent = unit; ctl.appendChild(u); }
  container.append(lab, ctl);
  return el;
}

function renderRoomForm() {
  const f = $('roomForm'); f.innerHTML = '';
  for (const [k, def] of Object.entries(S.cat.room)) field(f, k, def, S.scen.room[k], (v) => { S.scen.room[k] = v; changed('room'); });
}
function renderPersonForm() {
  const f = $('personForm'); f.innerHTML = '';
  const fi = S.cat.field_info;
  for (const [k, def] of Object.entries(S.cat.person)) {
    if ((k === 'cover' || k === 'cover_parts') && S.scen.person.posture !== 'lying') continue;
    if (k === 'cover_parts' && S.scen.person.cover === 'none') continue;
    field(f, k, def, S.scen.person[k], (v) => { S.scen.person[k] = v; changed('person'); }, { ...(fi[k] && !def.options ? fi[k] : {}), label: def.label, unit: def.unit, step: k === 'yaw' ? 5 : 0.05 });
  }
}

const CAT_COL = { fan: '#4f86f0', ac: '#3cc8e6', opening: '#5ac878', heat: '#f08a3c', furniture: '#7d8aa8', person: '#e8b89c' };
function renderThingList() {
  const ul = $('thingList'); ul.innerHTML = '';
  const you = document.createElement('li');
  you.innerHTML = `<span class="dot" style="background:${CAT_COL.person}"></span>You<span class="t">${esc(S.scen.person.posture)}</span>`;
  you.className = S.sel === '__you' ? 'sel' : ''; you.onclick = () => { S.plan.select('__you'); selectThing('__you'); openTab('room'); };
  ul.appendChild(you);
  for (const o of S.scen.objects) {
    const t = S.cat.types[o.type];
    const li = document.createElement('li');
    li.className = o.id === S.sel ? 'sel' : '';
    const extra = t.speeds ? `${o.speed != null ? o.speed + ' m/s' : o.setting}` : o.type === 'box' ? o.kind : o.type === 'heat_source' ? `${Math.round(o.power)} W` : t.label;
    li.innerHTML = `<span class="dot" style="background:${CAT_COL[t.category]}"></span>${esc(o.name || t.label)}<span class="t">${esc(extra)}</span>`;
    li.onclick = () => { S.plan.select(o.id); selectThing(o.id); };
    ul.appendChild(li);
  }
}

function renderInspector(valuesOnly = false) {
  const box = $('inspector');
  const o = S.scen.objects.find(x => x.id === S.sel);
  if (!o) { box.innerHTML = S.scen.objects.length ? '<p class="hint">Pick something in the list or on the floor plan to change it.</p>' : '<p class="hint">Add fans, vents, windows, furniture and heat sources above.</p>'; return; }
  if (valuesOnly) {
    for (const el of box.querySelectorAll('[data-key]')) { const v = o[el.dataset.key]; if (el.type === 'number') el.value = v == null ? '' : Math.round(v * 1000) / 1000; else if (el.type !== 'checkbox') el.value = v; }
    return;
  }
  const t = S.cat.types[o.type];
  box.innerHTML = `<h3>${esc(t.label)}</h3>`;
  const f = document.createElement('div'); f.className = 'form'; box.appendChild(f);
  for (const k of t.fields) {
    const info = { ...(S.cat.field_info[k] || {}) };
    if (k === 'kind') info.options = t.kinds;
    if (k === 'speed') info.label = `Speed (${t.speeds ? Object.entries(t.speeds).map(([a, b]) => `${a[0].toUpperCase()} ${b}`).join(' · ') : ''})`;
    field(f, k, {}, o[k], (v) => { o[k] = v; changed('inspector'); }, info);
  }
  const btns = document.createElement('div'); btns.className = 'btns';
  const dup = document.createElement('button'); dup.textContent = 'Duplicate';
  dup.onclick = () => { const c = { ...o, id: newId(), name: o.name }; if (c.x != null) c.x = Math.min(S.scen.room.width - 0.1, c.x + 0.3); if (c.along != null) c.along += 0.3; S.scen.objects.push(c); S.sel = c.id; S.plan.select(c.id); changed('inspector'); };
  const del = document.createElement('button'); del.textContent = 'Delete';
  del.onclick = () => removeSelected();
  btns.append(dup, del); box.appendChild(btns);
}

function removeSelected() {
  const i = S.scen.objects.findIndex(x => x.id === S.sel);
  if (i < 0) return;
  S.scen.objects.splice(i, 1); S.sel = null; S.plan.select(null); changed('inspector');
}

function addThing(type) {
  const t = S.cat.types[type], R = S.scen.room;
  const o = { id: newId(), type, ...JSON.parse(JSON.stringify(t.defaults)), name: t.defaults.name || t.label };
  if (o.x != null) o.x = Math.min(o.x, R.width - 0.3);
  if (o.z != null) o.z = Math.min(o.z, R.depth - 0.3);
  if (o.along != null) o.along = Math.min(o.along, (o.wall === 'left' || o.wall === 'right' ? R.depth : R.width) - 0.5);
  if (type === 'box' || type === 'heat_source' || type === 'ceiling_fan' || type === 'ceiling_vent') { o.x = R.width / 2; o.z = R.depth / 2; }
  S.scen.objects.push(o); S.sel = o.id; S.plan.select(o.id);
  changed('add');
}

// ---------------------------------------------------------------- UI: results
function renderLive() {
  const el = $('live');
  const y = S.live?.you;
  if (!y) { el.innerHTML = `<h3>How you're doing</h3><p class="hint">Starting… the air takes a few seconds of simulated time to get going.</p>`; return; }
  const pos = Math.min(1, y.wettedness / 1.0) * 100;
  const M = y.metabolic_w, cap = Math.max(M, y.cooling_capacity_w, 1);
  const seg = (v, c, t) => `<div title="${t}: ${fmt(v, 0)} W" style="width:${Math.max(0, v) / cap * 100}%;background:${c}"></div>`;
  const parts = y.parts.map(p => `<tr><td>${p.name}</td><td>${fmt(p.speed, 2)}</td><td>${fmt(p.airTemp, 1)}</td><td>${fmt(p.conv + p.rad, 0)}</td><td>${fmt(p.evapMax, 0)}</td></tr>`).join('');
  const m = S.measure;
  el.innerHTML = `
    <h3>How you're doing ${m ? '<span style="color:var(--accent2)">· measuring</span>' : '<span style="color:var(--dim);text-transform:none;letter-spacing:0">(live)</span>'}</h3>
    <div class="verdict">${esc(y.verdict)}</div>
    <div class="gauge"><div class="needle" style="left:calc(${pos}% - 2px)"></div></div>
    <div class="gauge-labels"><span>dry</span><span>clammy</span><span>sweaty</span><span>soaked</span></div>
    <div class="kv">
      <span>Skin wettedness</span><span><b>${fmt(y.wettedness, 2)}</b></span>
      <span>Air at your skin</span><span>${fmt(y.air_speed_at_skin, 2)} m/s · ${fmt(y.air_temp_at_skin, 1)} °C</span>
      <span>Heat you make</span><span>${fmt(M, 0)} W</span>
      <span>Room can take away (max)</span><span>${fmt(y.cooling_capacity_w, 0)} W</span>
      <span>Sweat</span><span>${fmt(y.sweat_l_per_hour * 1000, 0)} ml/h evaporating</span>
    </div>
    <div class="budget">
      <div class="b">${seg(y.convection_w, '#4f86f0', 'Convection')}${seg(y.radiation_w, '#8f6fe0', 'Radiation')}${seg(y.breathing_w, '#6fb0c0', 'Breathing')}${seg(y.sweat_evaporated_w, '#39d3a6', 'Sweat drying')}${seg(Math.max(0, y.sweat_capacity_w - y.sweat_evaporated_w), '#39d3a633', 'Spare sweat capacity')}</div>
      <div class="lg"><span><i style="background:#4f86f0"></i>air ${fmt(y.convection_w, 0)} W</span><span><i style="background:#8f6fe0"></i>walls ${fmt(y.radiation_w, 0)} W</span><span><i style="background:#6fb0c0"></i>breath ${fmt(y.breathing_w, 0)} W</span><span><i style="background:#39d3a6"></i>sweat ${fmt(y.sweat_evaporated_w, 0)} W</span></div>
    </div>
    <table class="parts"><tr><th>Part</th><th>m/s</th><th>°C</th><th>dry W</th><th>sweat max W</th></tr>${parts}</table>
    ${S.liveRoom ? `<div class="kv"><span>Room average</span><span>${fmt(S.liveRoom.mean_temp, 1)} °C · ${fmt(S.liveRoom.mean_speed, 2)} m/s</span></div>` : ''}`;
}

function renderStats() {
  const sv = S.solver; if (!sv) return;
  const g = sv.grid;
  $('simStats').textContent = `${fmt(sv.time, 1)} s simulated · ${fmt(S.rate, 2)}× real time · ${g.nx - 2}×${g.ny - 2}×${g.nz - 2} cells (${(g.dx * 100).toFixed(1)} cm)`;
  const m = S.measure;
  if (m) {
    const p = Math.min(1, sv.time / m.seconds);
    const bar = $('jobBanner').querySelector('.pbar div'); if (bar) bar.style.width = (p * 100).toFixed(1) + '%';
    const t = $('jobBanner').querySelector('.jt'); if (t) t.textContent = `${fmt(sv.time, 0)} / ${m.seconds} s`;
  }
}

function renderJobBanner() {
  const b = $('jobBanner'), m = S.measure;
  if (!m) { b.classList.remove('on'); b.innerHTML = ''; $('btnMeasure').textContent = 'Measure & save'; return; }
  b.innerHTML = `${m.job ? 'Claude asked for' : 'Measuring'}: <b>${esc(m.label || S.scen.name)}</b> · <span class="jt"></span> <button id="btnCancelJob" style="margin-left:8px">Cancel</button><div class="pbar"><div></div></div>`;
  b.classList.add('on');
  $('btnCancelJob').onclick = () => cancelMeasure('cancelled in the app');
  $('btnMeasure').textContent = 'Measuring…';
}

function renderWarnings() {
  $('warnings').innerHTML = S.warnings.map(w => `<div>${esc(w)}</div>`).join('');
}

function renderLegend() {
  const o = S.view.opts, speed = o.mode === 'speed';
  const grad = speed ? 'linear-gradient(90deg,#30123b,#4662d7,#36a9e1,#1be5b5,#74fe5d,#c9ef34,#fbb938,#f56918,#c92903,#7a0403)'
    : 'linear-gradient(90deg,#3b4cc0,#dddddd,#b40426)';
  $('legend').innerHTML = speed
    ? `Air speed (m/s)<div class="bar" style="background:${grad}"></div><div class="ticks"><span>0</span><span>max <input id="lgMax" type="number" step="0.1" min="0.1" value="${o.speedMax}"></span></div>`
    : `Temperature (°C)<div class="bar" style="background:${grad}"></div><div class="ticks"><span><input id="lgMin" type="number" step="0.5" value="${o.tMin}"></span><span><input id="lgMax" type="number" step="0.5" value="${o.tMax}"></span></div>`;
  if (speed) $('lgMax').onchange = (e) => { o.speedMax = Math.max(0.1, +e.target.value); };
  else { $('lgMin').onchange = (e) => { o.tMin = +e.target.value; }; $('lgMax').onchange = (e) => { o.tMax = +e.target.value; }; }
}

async function refreshSaved() { try { S.results = await api('/api/results'); } catch (e) { report(e); } renderSaved(); }
function renderSaved() {
  const ul = $('savedList'); ul.innerHTML = '';
  if (!S.results.length) { ul.innerHTML = '<li class="hint" style="display:block">Press “Measure & save” to keep a result, then compare setups.</li>'; return; }
  for (const r of S.results) {
    const li = document.createElement('li');
    li.innerHTML = `<input type="checkbox" ${S.compareSel.has(r.id) ? 'checked' : ''}><span class="lab" title="${esc(r.verdict)}">${esc(r.label)}</span><span class="w lvl${r.level ?? 1}" title="skin wettedness">${fmt(r.wettedness, 2)}</span><button class="del" title="Delete">×</button>`;
    li.querySelector('input').onchange = (e) => { e.target.checked ? S.compareSel.add(r.id) : S.compareSel.delete(r.id); };
    li.querySelector('.lab').onclick = () => showResult(r.id);
    li.querySelector('.del').onclick = async () => { await api('/api/results/delete', { body: { id: r.id } }); S.compareSel.delete(r.id); refreshSaved(); };
    ul.appendChild(li);
  }
}

async function showResult(id) {
  const r = await api('/api/result?id=' + encodeURIComponent(id));
  const y = r.you || {};
  modal(`<h2 style="margin-top:0">${esc(r.label)}</h2>
    <p><b>${esc(y.verdict)}</b></p>
    <table class="cmp">
      <tr><td>Skin wettedness</td><td>${fmt(y.wettedness, 2)}</td></tr>
      <tr><td>Heat you make</td><td>${fmt(y.metabolic_w, 0)} W</td></tr>
      <tr><td>Taken away now</td><td>${fmt(y.heat_removed_w, 0)} W (air ${fmt(y.convection_w, 0)}, walls ${fmt(y.radiation_w, 0)}, breath ${fmt(y.breathing_w, 0)}, sweat ${fmt(y.sweat_evaporated_w, 0)})</td></tr>
      <tr><td>Most it could take</td><td>${fmt(y.cooling_capacity_w, 0)} W</td></tr>
      <tr><td>Air at your skin</td><td>${fmt(y.air_speed_at_skin, 2)} m/s · ${fmt(y.air_temp_at_skin, 1)} °C</td></tr>
      <tr><td>Room</td><td>${fmt(r.room?.mean_temp, 1)} °C · ${fmt(r.room?.mean_speed, 2)} m/s average</td></tr>
      <tr><td>Simulation</td><td>${fmt(r.sim_seconds, 0)} s, averaged over the last ${fmt(r.averaged_seconds, 0)} s · ${(r.cell_size * 100).toFixed(1)} cm cells · took ${fmt(r.wall_seconds, 0)} s</td></tr>
    </table>
    <p style="margin-top:14px"><button id="btnLoadRes" class="primary">Open this room</button></p>`);
  $('btnLoadRes').onclick = () => { S.scen = normalizeScenario(r.scenario, S.cat); closeModal(); renderAll(); changed('load'); };
}

async function compare() {
  const ids = [...S.compareSel];
  if (ids.length < 2) { flash('Tick two or more saved results to compare.'); return; }
  const rs = (await Promise.all(ids.map(id => api('/api/result?id=' + encodeURIComponent(id)).catch(() => null)))).filter(Boolean);
  rs.sort((a, b) => (a.you?.wettedness ?? 9) - (b.you?.wettedness ?? 9));
  const rows = rs.map((r, i) => { const y = r.you || {}; return `<tr class="${i === 0 ? 'best' : ''}"><td>${esc(r.label)}</td><td>${fmt(y.wettedness, 2)}</td><td>${fmt(y.heat_removed_w, 0)}</td><td>${fmt(y.cooling_capacity_w, 0)}</td><td>${fmt(y.convection_w, 0)}</td><td>${fmt(y.sweat_capacity_w, 0)}</td><td>${fmt(y.air_speed_at_skin, 2)}</td><td>${fmt(y.air_temp_at_skin, 1)}</td></tr>`; }).join('');
  modal(`<h2 style="margin-top:0">Driest first</h2><table class="cmp"><tr><th>Setup</th><th>Wettedness</th><th>Heat removed W</th><th>Max removable W</th><th>Air W</th><th>Sweat max W</th><th>Air at skin m/s</th><th>°C</th></tr>${rows}</table><p class="hint">Lower wettedness means less sweat on your skin. “Max removable” is the most heat the setup could take off you if you sweated all over.</p>`);
}

function modal(html) { $('modalBody').innerHTML = html; $('modal').classList.add('on'); }
function closeModal() { $('modal').classList.remove('on'); }
let flashTimer;
function flash(text) {
  let el = document.getElementById('flash');
  if (!el) { el = document.createElement('div'); el.id = 'flash'; el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#1d2b40;border:1px solid #2c4d7a;padding:9px 16px;border-radius:8px;z-index:20;transition:opacity .3s'; document.body.appendChild(el); }
  el.textContent = text; el.style.opacity = 1;
  clearTimeout(flashTimer); flashTimer = setTimeout(() => { el.style.opacity = 0; }, 3500);
}

function openTab(name) {
  for (const b of $('tabs').children) b.classList.toggle('on', b.dataset.tab === name);
  for (const t of document.querySelectorAll('.tab')) t.classList.toggle('on', t.id === 'tab-' + name);
}
function renderRunBtn() { $('btnRun').textContent = S.running ? 'Pause' : 'Play'; }

function renderAll() {
  $('roomName').value = S.scen.name;
  $('quality').value = S.scen.sim.quality;
  renderRoomForm(); renderPersonForm(); renderThingList(); renderInspector();
  S.plan.set(S.scen);
}

function applySliceInputs() {
  const v = S.view; if (!v) return; const R = S.scen.room;
  v.opts.slices.y = $('chkSliceY').checked ? +$('sliceY').value * R.height : null;
  v.opts.slices.x = $('chkSliceX').checked ? +$('sliceX').value * R.width : null;
  v.opts.slices.z = $('chkSliceZ').checked ? +$('sliceZ').value * R.depth : null;
  v.opts.particles = $('chkParticles').checked;
}

function measureDialog() {
  if (S.measure) return;
  const guess = S.scen.objects.filter(o => S.cat.types[o.type].category === 'fan' || S.cat.types[o.type].category === 'ac').map(o => `${o.name}${o.setting ? ' ' + o.setting : ''}`).join(' + ') || 'No fan';
  modal(`<h2 style="margin-top:0">Measure &amp; save</h2>
    <p class="hint">Starts the air from still, runs it for the time below and averages the end of the run, so different setups compare fairly.</p>
    <div class="form" style="grid-template-columns:auto 1fr;max-width:440px">
      <label>Name</label><input id="mLabel" type="text" value="${esc(guess)}" style="width:100%">
      <label>Simulated time</label><select id="mSecs"><option value="20">20 s (quick)</option><option value="40" selected>40 s</option><option value="90">90 s</option><option value="180">3 min (slow natural convection)</option></select>
    </div>
    <p style="margin-top:14px"><button id="mGo" class="accent">Start</button></p>`);
  $('mGo').onclick = () => { const secs = +$('mSecs').value; closeModal(); S.running = true; renderRunBtn(); startMeasure({ seconds: secs, label: $('mLabel').value.trim() || guess }); };
}

// ---------------------------------------------------------------- UI: static wiring
function buildStaticUI() {
  for (const b of $('tabs').children) b.onclick = () => openTab(b.dataset.tab);
  const sel = $('addType');
  const groups = {};
  for (const [k, t] of Object.entries(S.cat.types)) (groups[t.category] ||= []).push([k, t]);
  const names = { fan: 'Fans', ac: 'Air conditioning', opening: 'Windows and doors', heat: 'Heat', furniture: 'Furniture', person: 'People' };
  for (const [g, list] of Object.entries(groups)) {
    const og = document.createElement('optgroup'); og.label = names[g] || g;
    for (const [k, t] of list) { const o = document.createElement('option'); o.value = k; o.textContent = t.label; og.appendChild(o); }
    sel.appendChild(og);
  }
  $('btnAdd').onclick = () => addThing(sel.value);
  $('roomName').onchange = (e) => { S.scen.name = e.target.value || 'My room'; changed('name'); };
  $('quality').onchange = (e) => { S.scen.sim.quality = e.target.value; changed('quality'); };
  $('btnRun').onclick = () => { S.running = !S.running; renderRunBtn(); };
  $('btnRestart').onclick = () => { if (S.measure) cancelMeasure('restarted'); S.solver?.reset(); S.live = null; S.liveRoom = null; renderLive(); };
  $('btnMeasure').onclick = measureDialog;
  $('btnCompare').onclick = compare;
  $('modalX').onclick = closeModal;
  $('modal').onclick = (e) => { if (e.target.id === 'modal') closeModal(); };
  for (const b of $('modeSeg').children) b.onclick = () => { for (const x of $('modeSeg').children) x.classList.toggle('on', x === b); S.view.opts.mode = b.dataset.mode; renderLegend(); };
  for (const b of $('camSeg').children) b.onclick = () => S.view?.setView(b.dataset.cam);
  $('btnSnap').onclick = async () => {
    if (!S.view?.solver) return;
    const blob = await S.view.capture();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = `AirflowLab ${S.scen.name} ${S.view.opts.mode}.png`.replace(/[^A-Za-z0-9 ._-]/g, ''); a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  for (const id of ['chkParticles', 'chkSliceY', 'chkSliceX', 'chkSliceZ', 'sliceY', 'sliceX', 'sliceZ']) $(id).oninput = applySliceInputs;
  $('btnExport').onclick = async () => {
    const r = await api('/api/export', { raw: true }); const blob = await r.blob();
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'AirflowLab for Claude.md'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $('btnCopyJson').onclick = async () => { const t = JSON.stringify(S.scen, null, 1); $('jsonBox').value = t; try { await navigator.clipboard.writeText(t); flash('Room copied'); } catch { flash('Select the text and copy it'); } };
  $('btnPasteJson').onclick = async () => {
    let t = $('jsonBox').value.trim();
    if (!t) { try { t = await navigator.clipboard.readText(); } catch { /* no permission */ } }
    try { const s = JSON.parse(t.replace(/^```(json)?|```$/g, '')); S.scen = normalizeScenario(s, S.cat); renderAll(); changed('paste'); flash('Room loaded'); }
    catch (e) { flash('That isn\'t valid room JSON: ' + e.message); }
  };
  $('btnClaudeInstall').onclick = async () => {
    const box = $('claudeStatus'); box.className = 'status-box'; box.textContent = 'Adding…';
    try {
      const r = await api('/api/claude-desktop/install', { body: {} });
      const ok = r.test?.ok;
      box.className = 'status-box ' + (ok ? 'ok' : 'bad');
      box.textContent = (ok ? `Added (${r.test.tools} tools). Quit Claude Desktop from its tray icon and open it again, then ask it to use AirflowLab.` : `Added to ${r.path}, but the self-test failed: ${r.test?.error}`);
    } catch (e) { box.className = 'status-box bad'; box.textContent = e.message; }
  };
  api('/api/claude-desktop').then(st => { if (st.installed) { $('claudeStatus').className = 'status-box ok'; $('claudeStatus').textContent = 'AirflowLab is set up in Claude Desktop.'; } }).catch(() => {});
  $('btnUpdate').onclick = async () => {
    const box = $('updateStatus'); box.textContent = 'Checking…';
    try {
      const r = await api('/api/update/check');
      if (r.error) { box.textContent = r.error; return; }
      if (!r.available) { box.textContent = `You have the newest version (${r.current}).`; return; }
      box.innerHTML = `Version ${esc(r.latest)} is out (you have ${esc(r.current)}). ${r.can_update ? '<button id="btnDoUpdate" class="primary">Update now</button>' : esc(r.reason)}`;
      const b = $('btnDoUpdate');
      if (b) b.onclick = async () => { box.textContent = 'Updating…'; try { await api('/api/update/apply', { body: {} }); box.textContent = 'Updated. AirflowLab is restarting and will open a new window; you can close this one.'; } catch (e) { box.textContent = e.message; } };
    } catch (e) { box.textContent = e.message; }
  };
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, select, textarea')) return;
    if (e.code === 'Space') { e.preventDefault(); S.running = !S.running; renderRunBtn(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && S.sel && S.sel !== '__you') removeSelected();
    if (e.key === 'Escape') closeModal();
  });
  // presets
  api('/api/presets').then(list => {
    const ul = $('presetList'); ul.innerHTML = '';
    for (const p of list) {
      const li = document.createElement('li'); li.innerHTML = `<b>${esc(p.name)}</b><span>${esc(p.description)}</span>`;
      li.onclick = () => { S.scen = normalizeScenario(p.scenario, S.cat); S.sel = null; renderAll(); changed('preset'); flash(`Loaded “${p.name}”`); };
      ul.appendChild(li);
    }
  }).catch(report);
}

start().catch((e) => { report(e); showFatal(`<h2>AirflowLab couldn't start</h2><p>${esc(e.message)}</p>`); });
window.__airflow = S; // for tests
void KIND;
