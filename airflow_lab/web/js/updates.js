// Updates on both pages: the version in the corner, one look for a new version a day, a plain
// banner when there is one, and windows that follow AirflowLab into the new version by
// themselves instead of going stale (the server gets a new token each time it starts).
import { h, button, toast, icon } from './ui.js';
import { NEWS, showNews } from './news.js';

export const VERSION = document.querySelector('meta[name=app-version]')?.content || '';
const TOKEN = document.querySelector('meta[name=app-token]')?.content || '';
const DAY = 864e5, NOTE = 'airflowlab-note', LAST = 'airflowlab-reloaded';
const today = () => new Date().toLocaleDateString('en-CA');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let busy = () => false, settings = null, bar = null, reloading = false, updating = false;

export const newer = (a, b) => {  // is version a newer than b? ("0.10.0" > "0.9.3")
  const p = (v) => String(v || '').replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0), x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length, 3); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};
export const isUpdating = () => updating || reloading;

async function call(method, path, body) {
  const r = await fetch(path, { method, cache: 'no-store', headers: { 'X-Token': TOKEN, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (restarted(r.status, j.error)) throw new Error('AirflowLab restarted');
  if (!r.ok) throw new Error(j.error || `Error ${r.status}`);
  return j;
}
const remember = (part) => { if (settings) Object.assign(settings, part); return call('POST', '/api/studio/settings', part).catch(() => {}); };

// The thin bar above the header. One at a time.
function showBar(kids, { close = null, look = '' } = {}) {
  bar?.remove();
  bar = h('div', { class: `update-bar ${look}`, role: 'status' }, ...kids, close ? h('button', { type: 'button', class: 'x', title: 'Hide until tomorrow', 'aria-label': 'Hide until tomorrow', onclick: close }, icon('close', 16)) : null);
  document.body.prepend(bar);
}
const hideBar = () => { bar?.remove(); bar = null; };

// Every page calls this once at the start. settings: the page's own copy of the app settings, if it keeps one.
export function startUpdates({ settings: given = null, busy: isBusy = null } = {}) {
  settings = given; if (isBusy) busy = isBusy;
  for (const el of document.querySelectorAll('.ver')) { el.textContent = `version ${VERSION}`; el.title = `AirflowLab ${VERSION}`; }
  afterReload();
  daily().catch(() => {});
}

async function daily() {
  const s = settings || await call('GET', '/api/studio/settings');
  let latest = s.latest || '';
  if (!(Date.now() - (s.checked || 0) < DAY)) {  // at most once a day, whichever page opens first
    const r = await call('GET', '/api/update/check').catch(() => ({ error: true }));
    if (!r.error) latest = r.available ? r.latest : '';
    await remember({ checked: Date.now(), latest });
  }
  if (latest && newer(latest, VERSION) && s.hide !== today()) offer(latest);
}

function offer(latest) {
  showBar([icon('redo', 18), h('span', {}, `A new version (${latest}) is ready.`), button('Update now', () => update(latest), { look: 'line', small: true, id: 'btnUpdateNow' })],
    { close: () => { hideBar(); remember({ hide: today() }); } });
}

// Install the new version, wait for AirflowLab to come back, then reload this same window into it.
export async function update(latest = '') {
  if (updating) return;
  if (busy()) { toast('A video is being made right now. Update when it is done; the banner stays until then.'); return; }
  updating = true;
  showBar([h('span', { class: 'spinner' }), h('span', {}, `Updating${latest ? ` to version ${latest}` : ''}. This window reloads by itself when it is done.`)], { look: 'busy' });
  try { await call('POST', '/api/update/apply', {}); }
  catch (e) {
    if (!(e instanceof TypeError)) {  // a real answer: say what went wrong (a lost connection means it is already restarting)
      updating = false;
      showBar([h('span', {}, `The update did not work. ${e.message}`), button('Try again', () => update(latest), { look: 'line', small: true })], { close: hideBar, look: 'bad' });
      return;
    }
  }
  sessionStorage.setItem(NOTE, JSON.stringify({ from: VERSION }));
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    await sleep(700);
    try { const j = await (await fetch('/api/hello?from=page', { cache: 'no-store' })).json(); if (j.version && j.version !== VERSION) { reloading = true; location.reload(); return; } } catch { /* restarting */ }
  }
  showBar([h('span', {}, 'The new version opened in a window of its own. You can close this one.')]);
}

// A 403 "bad token" means AirflowLab restarted (after an update, or after it was closed and opened again).
// The pages' own api helpers call this; it reloads the window once and says why afterwards.
export function restarted(status, error) {
  if (status !== 403 || error !== 'bad token') return false;
  if (reloading) return true;
  reloading = true;
  if (Date.now() - (+sessionStorage.getItem(LAST) || 0) < 20000) {  // reloaded a moment ago and still refused: don't loop
    showBar([h('span', {}, 'AirflowLab restarted. Close this window and open AirflowLab again.')], { look: 'bad' });
    return true;
  }
  sessionStorage.setItem(LAST, String(Date.now()));
  if (!sessionStorage.getItem(NOTE)) sessionStorage.setItem(NOTE, JSON.stringify({ from: VERSION }));
  location.reload();
  return true;
}

// A note after the window reloaded, and the first time a new version runs (however it got here).
async function afterReload() {
  const raw = sessionStorage.getItem(NOTE); sessionStorage.removeItem(NOTE); let n = {}; try { n = JSON.parse(raw) || {}; } catch { /* old note */ }
  const s = settings || await call('GET', '/api/studio/settings').catch(() => ({})), old = n.from || s.ver || (s.seen || s.roomseen ? 'older' : ''); if (s.ver !== VERSION) remember({ ver: VERSION });
  const fresh = old && old !== VERSION; if (!fresh && !raw) return;
  setTimeout(() => toast(fresh ? `This is version ${VERSION} now.` : 'AirflowLab restarted, so this window reloaded.', { ms: fresh ? 15000 : 8000, action: fresh && NEWS[0][0] === VERSION ? ['What is new?', showNews] : null }), 600);
}
