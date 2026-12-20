// The Help window, the same on both pages: how do I..., what the words mean, letting Claude do
// it, updates. Each page adds its own questions; most answers can show the way.

import { h, fill, button, icon, dialog, toast, copyText, more } from './ui.js';

// ---------- Claude ----------
function claudePart(api, { exportable = true, room = null } = {}) {
  const box = h('div', { class: 'status-box' }); api('GET', '/api/claude-desktop').then(st => { if (st.installed) { box.className = 'status-box ok'; box.textContent = 'Claude Desktop already knows AirflowLab.'; } }).catch(() => {});
  const install = async () => { box.className = 'status-box'; box.textContent = 'One moment...'; try { const r = await api('POST', '/api/claude-desktop/install', {}), ok = r.test?.ok; box.className = 'status-box ' + (ok ? 'ok' : 'bad'); box.textContent = ok ? 'Done. Now close Claude Desktop completely (right-click its icon next to the clock, then Quit) and open it again.' : `It was added, but the test did not work: ${r.test?.error}`; } catch (e) { box.className = 'status-box bad'; box.textContent = e.message; } };
  return [h('p', {}, 'If you have the Claude app on this PC, Claude can use AirflowLab for you: build a room, try fans, make a whole video.'), button('Add AirflowLab to Claude Desktop', install, { pic: 'plus', id: 'btnClaudeInstall' }), box, h('p', { class: 'hint' }, 'Then just ask, for example: "Use AirflowLab. I sweat at night. Where should my fan go?" or "Make me an AirflowLab clip about a moose blocking a ceiling fan."'),
    exportable ? [h('h3', {}, 'In any other Claude chat'), h('p', { class: 'hint' }, 'Saves one file with your room and your last results. Drop it into a chat and ask what to try next.'), button('Save the file for Claude', () => saveFile(api), { pic: 'folder', id: 'btnExport' })] : null, room ? more('json', () => room(), 'Copy or paste a room as text') : null];
}
async function saveFile() { const token = document.querySelector('meta[name=app-token]').content, r = await fetch('/api/export', { headers: { 'X-Token': token } }), a = h('a', { href: URL.createObjectURL(await r.blob()), download: 'AirflowLab for Claude.md' }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); toast('Saved in your Downloads folder.'); }
// ---------- updates ----------
function updatePart(api, gpu) {
  const ver = document.querySelector('meta[name=app-version]').content, box = h('div', { class: 'status-box' }), check = async () => { box.textContent = 'Looking...'; try { const r = await api('GET', '/api/update/check'); if (r.error) { box.textContent = 'Could not look for updates. Is this PC online?'; return; } if (!r.available) { box.textContent = `You have the newest version (${r.current}).`; return; } fill(box, `Version ${r.latest} is out, you have ${r.current}. `, r.can_update ? button('Update now', async () => { box.textContent = 'Updating...'; try { await api('POST', '/api/update/apply', {}); box.textContent = 'Updated. A new window opens in a moment, you can close this one.'; } catch (e) { box.textContent = e.message; } }, { look: 'go' }) : r.reason); } catch (e) { box.textContent = e.message; } };
  return [h('p', {}, `This is AirflowLab ${ver}.`), button('Look for updates', check, { pic: 'redo', id: 'btnUpdate' }), box, gpu ? h('p', { class: 'hint' }, `Graphics card: ${gpu}`) : null];
}

// asks: [[question, answer (text or elements), show: function or null]]; words: [[word, meaning]]; parts: [[title, icon, content function]]
export function helpWindow(api, { asks, words, parts = [], gpu = '', tour = null, claude = {} }) {
  const body = h('div', {}), tabs = h('div', { class: 'chips', style: 'margin-top:6px' }); const close = dialog('Help', { wide: true }, tabs, body); close.box.style.width = 'min(820px, 100%)';
  const P = [['How do I...?', 'help', () => [tour ? h('div', { class: 'note', style: 'display:flex;align-items:center;gap:14px' }, icon('wand', 24), h('span', { style: 'flex:1' }, 'New here, or forgot where things are?'), button('Show me around', () => { close(); tour(); }, { look: 'go' })) : null, asks.map(([q, a, show]) => h('details', { class: 'more', style: 'margin-top:0' }, h('summary', { style: 'color:var(--text);font-weight:600' }, icon('down', 16), h('span', {}, q)), h('div', { class: 'more-body', style: 'padding:0 0 12px 23px' }, h('p', {}, a), show ? button('Show me', () => { close(); show(); }, { pic: 'play', small: true }) : null)))]], ['What the words mean', 'words', () => h('table', { class: 'acc' }, words.map(([w, m]) => h('tr', {}, h('td', { style: 'white-space:nowrap;font-weight:600' }, w), h('td', {}, m))))], ...parts, ['Let Claude do it', 'chat', () => claudePart(api, claude)], ['Updates', 'gear', () => updatePart(api, gpu)]];
  const open = (i) => { [...tabs.children].forEach((b, k) => b.classList.toggle('on', k === i)); fill(body, P[i][2]()); }; fill(tabs, P.map(([t], i) => h('button', { type: 'button', onclick: () => open(i) }, t))); open(0); return { close, open };
}
export { copyText };
