// The building blocks both pages share: buttons, sliders whose ends have names, switches,
// color dots, "More options", dialogs that close with Esc, and messages with an Undo.

import { icon } from './icons.js';
import { lenText, parseLen, tempText, parseTemp, speedText, parseSpeed, timeText, parseTime, parseNum } from './units.js';

export const $ = (s, el = document) => el.querySelector(s);
export function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) { if (v === undefined || v === null || v === false) continue; if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else if (k in e && k !== 'list' && k !== 'type' && k !== 'style') e[k] = v; else e.setAttribute(k, v === true ? '' : v); }
  for (const c of kids.flat(4)) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}
export const fill = (el, ...kids) => { el.replaceChildren(...kids.flat(4).filter(c => c !== null && c !== undefined && c !== false)); return el; };
export { icon };

// ---------- buttons ----------
// look: '' quiet, 'go' the one thing to press next, 'line' outlined, 'danger'
export const button = (label, onclick, { look = '', pic = null, title = null, small = false, id = null, disabled = false, wide = false } = {}) => h('button', { type: 'button', class: [look, small && 'small', wide && 'wide', pic && label && 'has-pic', pic && !label && 'only-pic'].filter(Boolean).join(' '), onclick, title, id, disabled, 'aria-label': label ? null : title }, pic && icon(pic, small ? 16 : 18), label && h('span', {}, label));

// A button that opens a small panel, for a few sliders one wants at hand. Esc or a click anywhere else closes it.
// beside: finds the element it should not cover (the picture the sliders change)
export function popButton(label, pic, kids, { id = null, title = null, beside = null } = {}) {
  const panel = h('div', { class: 'pop', role: 'group', 'aria-label': label, hidden: true }), b = button(label, () => put(panel.hidden), { id, pic, title }), box = h('div', { class: 'pop-box' }, b, panel);
  const out = (e) => { if (!box.contains(e.target)) put(false); }, esc = (e) => { if (e.key !== 'Escape' || typing()) return; e.stopPropagation(); put(false); b.focus(); }, shut = () => put(false);
  const put = (on) => {
    panel.hidden = !on; b.classList.toggle('on', on); b.setAttribute('aria-expanded', String(on)); const f = on ? 'addEventListener' : 'removeEventListener'; document[f]('pointerdown', out, true); document[f]('keydown', esc, true); window[f]('resize', shut);
    if (on) { fill(panel, kids(shut)); const r = b.getBoundingClientRect(), v = beside?.()?.getBoundingClientRect(), w = panel.offsetWidth, far = innerWidth - w - 8; panel.style.left = `${v && v.right + 10 < far ? v.right + 10 : Math.max(8, Math.min(far, r.left + r.width / 2 - w / 2))}px`; panel.style.top = `${Math.max(8, Math.min(innerHeight - panel.offsetHeight - 8, r.bottom + 6))}px`; }
  };
  b.setAttribute('aria-expanded', 'false'); box.put = put; return box;
}

// ---------- choosing one of a few ----------
let names = 0;
// options: [[value, label, icon?, title?]]
export function seg(options, value, set, { label = '', wrap = false } = {}) {
  const box = h('div', { class: 'seg' + (wrap ? ' wrap' : ''), role: 'radiogroup', 'aria-label': label });
  const put = (v) => { for (const b of box.children) { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } };
  for (const [v, t, pic, title] of options) box.append(h('button', { type: 'button', role: 'radio', 'data-v': String(v), title, onclick: () => { put(v); set(v); } }, pic && icon(pic, 17), t && h('span', {}, t)));
  put(value); box.put = put; return box;
}
// the same with a picture and a line of explanation each. options: [[value, title, picture element or icon name, line]]
export function cards(options, value, set, { cols = 2, label = '' } = {}) {
  const box = h('div', { class: 'cards', role: 'radiogroup', 'aria-label': label, style: `--cols:${cols}` });
  const put = (v) => { for (const b of box.children) { const on = b.dataset.v === String(v); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } };
  for (const [v, t, pic, line] of options) box.append(h('button', { type: 'button', class: 'card', role: 'radio', 'data-v': String(v), onclick: () => { put(v); set(v); } }, typeof pic === 'string' ? h('span', { class: 'card-icon' }, icon(pic, 24)) : pic, h('b', {}, t), line && h('small', {}, line)));
  put(value); box.put = put; return box;
}
export function toggle(label, value, set, { hint = '' } = {}) {
  const i = h('input', { type: 'checkbox', role: 'switch', checked: !!value, onchange: (e) => set(e.target.checked) });
  return h('label', { class: 'toggle' }, h('span', {}, label, hint && h('small', {}, hint)), i, h('i', {}));
}

// ---------- numbers ----------
// How a kind of number is shown, typed and stepped. units: 'us' or 'metric'
export const KINDS = {
  len: { show: lenText, read: parseLen }, temp: { show: (v, u) => tempText(v, u), read: parseTemp }, speed: { show: speedText, read: parseSpeed }, time: { show: (v) => timeText(v), read: parseTime },
  deg: { show: (v) => `${Math.round(v)}°`, read: parseNum }, percent: { show: (v) => `${Math.round(v * 100)}%`, read: (t) => { const v = parseNum(t); return v === null ? null : v / 100; } }, times: { show: (v) => `${+v.toFixed(2)}×`, read: parseNum }, watts: { show: (v) => `${Math.round(v).toLocaleString('en-US')} W`, read: parseNum },
  plain: { show: (v) => String(+(+v).toFixed(3)), read: parseNum }, count: { show: (v) => Math.round(v).toLocaleString('en-US'), read: parseNum },
};
const clamp = (v, a, b) => Math.max(a ?? -Infinity, Math.min(b ?? Infinity, v));
// A number you can read as words and type over. set(v) gets the checked number; blank: what an empty box means (then set(null)).
export function numBox(value, set, { kind = 'plain', units = 'us', min = null, max = null, blank = null, show = null, read = null, label = '', size = 9 } = {}) {
  const K = KINDS[kind] || KINDS.plain, text = (v) => (v === null || v === undefined ? '' : (show || K.show)(v, units)); let now = value;
  const i = h('input', { type: 'text', class: 'num', value: text(value), placeholder: blank, 'aria-label': label, size, spellcheck: false, autocomplete: 'off' });
  i.put = (v) => { now = v; if (document.activeElement !== i) i.value = text(v); };
  i.addEventListener('focus', () => i.select());
  i.addEventListener('keydown', (e) => { if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { i.value = text(now); i.blur(); e.stopPropagation(); } });
  i.addEventListener('change', () => {
    if (!i.value.trim()) { if (blank !== null) { now = null; set(null); } else i.value = text(now); return; }
    const v = (read || K.read)(i.value, units); if (v === null || !Number.isFinite(v)) { i.value = text(now); i.classList.add('shake'); setTimeout(() => i.classList.remove('shake'), 400); return; } // not a number: what it was stays
    const w = clamp(v, min, max); now = w; i.value = text(w); set(w);
  });
  return i;
}
// A label, a slider with a name at each end, and the number, which can also be typed.
// min/max: the slider's reach; lo/hi: what may be typed. curve: 1 even, 2 or more: finer at the low end. set(v, sliding)
export function slider({ label, value, min, max, step = null, lo = min, hi = max, ends = null, kind = 'plain', units = 'us', show = null, read = null, curve = 1, set, title = null, hint = null, blank = null, auto = null }) {
  const N = 1000, at = (v) => N * Math.pow(clamp((v - min) / (max - min), 0, 1), 1 / curve), from = (x) => { let v = min + (max - min) * Math.pow(x / N, curve); if (step) v = Math.round(v / step) * step; return +clamp(v, min, max).toFixed(6); }, now = value ?? auto ?? min;
  const range = h('input', { type: 'range', min: 0, max: N, step: 1, value: at(now), 'aria-label': label, title }), box = numBox(value, (v) => { paint(v ?? auto ?? min); set(v, false); }, { kind, units, min: lo, max: hi, show, read, label, blank });
  const paint = (v) => { range.value = at(v); range.style.setProperty('--p', `${at(v) / N * 100}%`); range.setAttribute('aria-valuetext', (show || (KINDS[kind] || KINDS.plain).show)(v, units)); };
  range.addEventListener('input', () => { const v = from(+range.value); range.style.setProperty('--p', `${range.value / N * 100}%`); box.put(v); box.value = (show || (KINDS[kind] || KINDS.plain).show)(v, units); set(v, true); }); range.addEventListener('change', () => set(from(+range.value), false)); range.addEventListener('keydown', (e) => e.stopPropagation()); paint(now);
  const el = h('div', { class: 'slider' }, h('div', { class: 'slider-top' }, h('label', {}, label), box), range, ends && h('div', { class: 'ends' }, h('span', {}, ends[0]), h('span', {}, ends[1])), hint && h('p', { class: 'hint' }, hint));
  el.put = (v) => { box.put(v); if (document.activeElement !== range) paint(v ?? auto ?? min); }; return el;
}
// one line: label on the left, whatever it controls on the right
export const row = (label, ...ctl) => h('div', { class: 'row-line' }, h('label', {}, label), h('div', { class: 'ctl' }, ...ctl));
export const numRow = (label, value, set, opt = {}) => row(label, numBox(value, set, { label, ...opt }));
export const pick = (label, value, options, set) => row(label, h('select', { 'aria-label': label, onchange: (e) => set(e.target.value) }, options.map(([v, t]) => h('option', { value: v, selected: String(v) === String(value) }, t))));
export function text(label, value, set, { hint = '', rows = 0, max = 300, below = '', id = null, big = false } = {}) {
  const i = h(rows ? 'textarea' : 'input', { ...(rows ? { rows } : { type: 'text' }), id, value: value || '', placeholder: hint, maxLength: max, 'aria-label': label, class: big ? 'big-text' : null }); i.addEventListener('input', () => set(i.value));
  return h('div', { class: 'field' }, h('label', {}, label), i, below && h('p', { class: 'hint' }, below));
}

// ---------- colors ----------
// colors: ['#rrggbb', ...] or [['#rrggbb', 'name'], ...]; none: name of the "as it is" dot
export function swatches(colors, value, set, { none = null, custom = true, label = '' } = {}) {
  const box = h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': label }), list = colors.map(c => (Array.isArray(c) ? c : [c, c])), own = value && !list.some(([c]) => c.toLowerCase() === value.toLowerCase());
  const put = (v) => { for (const b of box.querySelectorAll('[data-v]')) { const on = b.dataset.v === (v || '').toLowerCase(); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); } };
  if (none !== null) box.append(h('button', { type: 'button', role: 'radio', class: 'sw none', 'data-v': '', title: none, 'aria-label': none, onclick: () => { put(''); set(null); } }));
  for (const [c, name] of list) box.append(h('button', { type: 'button', role: 'radio', class: 'sw', 'data-v': c.toLowerCase(), style: `--c:${c}`, title: name, 'aria-label': name, onclick: () => { put(c); set(c); } }));
  if (custom) { const i = h('input', { type: 'color', value: own ? value : list[0]?.[0] || '#ffffff', oninput: (e) => { w.dataset.v = e.target.value.toLowerCase(); w.style.setProperty('--c', e.target.value); w.classList.add('picked'); put(e.target.value); set(e.target.value, true); } }), w = h('label', { class: 'sw custom' + (own ? ' picked' : ''), 'data-v': own ? value.toLowerCase() : 'x', style: own ? `--c:${value}` : null, title: 'Any other color' }, own ? null : icon('plus', 16), i); box.append(w); }
  put(value); box.put = put; return box;
}
export const COLORS = [['#e5484d', 'red'], ['#f0782f', 'orange'], ['#f2c230', 'yellow'], ['#46a758', 'green'], ['#12a594', 'teal'], ['#3b82f6', 'blue'], ['#7c5cff', 'purple'], ['#e93d82', 'pink'], ['#8a5a34', 'brown'], ['#f4f4f0', 'white'], ['#8b929c', 'gray'], ['#1d2026', 'black']];

// ---------- more options, remembered ----------
const memory = { open: new Set(), save: () => {} };
export function rememberIn(list, save) { memory.open = new Set(list); memory.save = () => save([...memory.open]); }
export const isOpen = (key) => memory.open.has(key);
export function more(key, kids, label = 'More options') {
  const body = h('div', { class: 'more-body' }), make = () => { if (!body.childElementCount) fill(body, typeof kids === 'function' ? kids() : kids); }; if (isOpen(key)) make();
  return h('details', { class: 'more', open: isOpen(key), ontoggle: (e) => { const on = e.target.open; if (on) make(); if (on === isOpen(key)) return; on ? memory.open.add(key) : memory.open.delete(key); memory.save(); } }, h('summary', {}, icon('down', 16), h('span', {}, label)), body);
}

// ---------- pages inside a panel: a list of rows, each opens its own page ----------
export const pageRow = (pic, title, line, onclick, { badge = null } = {}) => h('button', { type: 'button', class: 'page-row', onclick }, icon(pic, 22), h('span', { class: 'pr-text' }, h('b', {}, title), h('small', { title: typeof line === 'string' ? line : null }, line)), badge, icon('next', 18));
export const pageHead = (title, back, { up = 'Back' } = {}) => h('button', { type: 'button', class: 'page-head', onclick: back, title: up }, icon('back', 20), h('b', {}, title));

// ---------- windows and messages ----------
const stack = []; // open dialogs, the newest last
export function dialog(title, ...kids) {
  let opt = {}; if (kids.length && kids[0] && typeof kids[0] === 'object' && !(kids[0] instanceof Node) && !Array.isArray(kids[0])) opt = kids.shift(); const was = document.activeElement;
  const box = h('div', { class: 'box' + (opt.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabIndex: -1 }, h('div', { class: 'box-head' }, h('h2', {}, title), opt.stay ? null : button('', () => close(), { pic: 'close', title: 'Close (Esc)' })), kids), veil = h('div', { class: 'dialog' }, box);
  const close = () => { const i = stack.indexOf(entry); if (i < 0) return; stack.splice(i, 1); veil.remove(); opt.onclose?.(); if (was?.isConnected) was.focus?.({ preventScroll: true }); }, entry = { close, stay: opt.stay };
  let pressed = false; veil.addEventListener('pointerdown', (e) => { pressed = e.target === veil; }); veil.addEventListener('click', (e) => { if (pressed && e.target === veil && !opt.stay) close(); }); // a drag that ends outside doesn't close it
  stack.push(entry); document.body.append(veil); (box.querySelector('[autofocus]') || box).focus({ preventScroll: true }); close.box = box; return close;
}
export const dialogOpen = () => stack.length > 0;
export const closeDialogs = () => { while (stack.length) stack[stack.length - 1].close(); };
// first in line for keys: Esc closes the newest window, Tab stays inside it
addEventListener('keydown', (e) => {
  const top = stack[stack.length - 1]; if (!top) return; if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (!top.stay) top.close(); return; }
  if (e.key === 'Tab') { const box = document.querySelectorAll('.dialog > .box'), all = [...box[box.length - 1].querySelectorAll('button, input, select, textarea, a[href], summary, [tabindex="0"]')].filter(q => !q.disabled && q.offsetParent !== null); if (!all.length) return; const i = all.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === all.length - 1) { e.preventDefault(); all[e.shiftKey ? all.length - 1 : 0].focus(); } }
}, true);
let toastBox = null, toastTimer = 0;
export function toast(message, { action = null, ms = null } = {}) {
  toastBox?.remove(); clearTimeout(toastTimer); const gone = () => { toastBox?.remove(); toastBox = null; };
  toastBox = h('div', { class: 'toast', role: 'status' }, h('span', {}, message), action && h('button', { type: 'button', onclick: () => { gone(); action[1](); } }, action[0])); document.body.append(toastBox); const bars = dialogOpen() ? [] : [...document.querySelectorAll('#warnings, #runBar, #runLine')].map(e => e.getBoundingClientRect()).filter(r => r.height > 4), top = Math.min(...bars.map(r => r.top)); if (Number.isFinite(top) && top > innerHeight / 2) { toastBox.style.bottom = `${innerHeight - top + 10}px`; const m = bars[0]; toastBox.style.left = `${m.left + m.width / 2}px`; } toastTimer = setTimeout(gone, ms ?? (action ? 9000 : 3200));
}
export const copyText = async (t, say = 'Copied') => { try { await navigator.clipboard.writeText(t); } catch { const a = h('textarea', { value: t }); document.body.append(a); a.select(); document.execCommand('copy'); a.remove(); } if (say) toast(say); };
export const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName) && !['range', 'checkbox', 'color', 'button'].includes(document.activeElement.type);
